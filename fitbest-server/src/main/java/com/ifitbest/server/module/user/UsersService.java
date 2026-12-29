package com.ifitbest.server.module.user;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Masks;
import com.ifitbest.server.common.util.Profiles;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.infra.integration.WechatGateway;
import com.ifitbest.server.infra.persistence.IdentityType;
import com.ifitbest.server.infra.persistence.User;
import com.ifitbest.server.infra.persistence.UserCredential;
import com.ifitbest.server.infra.persistence.UserCredentialRepo;
import com.ifitbest.server.infra.persistence.UserGoal;
import com.ifitbest.server.infra.persistence.UserGoalRepo;
import com.ifitbest.server.infra.persistence.UserIdentity;
import com.ifitbest.server.infra.persistence.UserIdentityRepo;
import com.ifitbest.server.infra.persistence.UserRepo;
import com.ifitbest.server.infra.redis.RedisCodeService;
import com.ifitbest.server.module.auth.AuthService;
import com.ifitbest.server.module.auth.TokenService;
import com.ifitbest.server.module.dooraccess.DoorAccessService;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/** 用户域服务 —— 资料 / 目标 / 身份绑定 / 密码 / 注销，契约与 NestJS UsersService 一致 */
@Service
public class UsersService {

    private static final BCryptPasswordEncoder BCRYPT = new BCryptPasswordEncoder();

    private final UserRepo users;
    private final UserIdentityRepo identities;
    private final UserCredentialRepo credentials;
    private final UserGoalRepo goals;
    private final RedisCodeService codes;
    private final TokenService tokens;
    private final WechatGateway wechat;
    private final AuthService auth;
    private final DoorAccessService doorAccess;

    public UsersService(UserRepo users, UserIdentityRepo identities, UserCredentialRepo credentials,
                        UserGoalRepo goals, RedisCodeService codes, TokenService tokens, WechatGateway wechat,
                        AuthService auth, DoorAccessService doorAccess) {
        this.users = users;
        this.identities = identities;
        this.credentials = credentials;
        this.goals = goals;
        this.codes = codes;
        this.tokens = tokens;
        this.wechat = wechat;
        this.auth = auth;
        this.doorAccess = doorAccess;
    }

    public record Verification(@NotNull IdentityType channel, @NotBlank @Pattern(regexp = "^\\d{6}$") String code) {
    }

    private User lockActiveUser(UUID userId) {
        return users.findForUpdate(userId).filter(user -> "active".equals(user.getStatus()))
            .orElseThrow(() -> BizException.unauthorized("登录已过期，请重新登录"));
    }

    private UserIdentity verifiedIdentity(UUID userId, IdentityType channel) {
        if (channel != IdentityType.phone && channel != IdentityType.email) {
            throw BizException.badRequest("请选择已验证的手机号或邮箱");
        }
        return identities.findByUserIdOrderByCreatedAtAsc(userId).stream()
            .filter(identity -> identity.getType() == channel && identity.getVerifiedAt() != null)
            .reduce((first, last) -> last)
            .orElseThrow(() -> BizException.badRequest("该账号没有可验证的联系方式"));
    }

    public Map<String, Object> sendSecurityCode(UUID userId, IdentityType channel) {
        return auth.sendSecurityCode(channel, verifiedIdentity(userId, channel).getIdentifier());
    }

    private RedisCodeService.Proof securityProof(UUID userId, Verification verification) {
        if (verification == null) throw BizException.badRequest("请先验证已有登录方式");
        var identity = verifiedIdentity(userId, verification.channel());
        var channel = identity.getType() == IdentityType.phone ? RedisCodeService.Channel.sms : RedisCodeService.Channel.email;
        return new RedisCodeService.Proof(channel, RedisCodeService.Scene.security, identity.getIdentifier(), verification.code());
    }

    private void verifySecurityCode(UUID userId, Verification verification) {
        codes.verifyTogether(securityProof(userId, verification));
    }

    private record Profile(User user, List<UserIdentity> identityList, boolean hasPassword, UserGoal goal) {
    }

    private Profile loadUser(UUID userId) {
        User user = users.findById(userId).orElse(null);
        if (user == null || !"active".equals(user.getStatus())) {
            throw BizException.notFound("账号不存在");
        }
        return new Profile(user, identities.findByUserIdOrderByCreatedAtAsc(userId),
            credentials.existsById(userId), goals.findById(userId).orElse(null));
    }

    private Map<String, Object> build(Profile profile) {
        return Profiles.build(profile.user(), profile.identityList(), profile.hasPassword(), profile.goal());
    }

    public Map<String, Object> getMe(UUID userId) {
        return build(loadUser(userId));
    }

    @Transactional
    public Map<String, Object> updateMe(UUID userId, String nickname, String avatar, String gender,
                                        Integer birthYear, java.time.LocalDate birthDate,
                                        java.math.BigDecimal heightCm, java.math.BigDecimal weightKg,
                                        java.util.Set<MeController.ProfileField> clear) {
        return updateMe(userId, nickname, avatar, gender, birthYear, birthDate, heightCm, weightKg, clear, null);
    }

    record FitnessPatch(String setup, List<String> preferences, Integer sessions, Integer minutes) {}

    @Transactional
    public Map<String, Object> updateMe(UUID userId, String nickname, String avatar, String gender,
                                        Integer birthYear, java.time.LocalDate birthDate,
                                        java.math.BigDecimal heightCm, java.math.BigDecimal weightKg,
                                        java.util.Set<MeController.ProfileField> clear, FitnessPatch fitness) {
        User user = lockActiveUser(userId);
        if (fitness != null) {
            if ("pending".equals(user.getFitnessSetup()) && fitness.setup() != null) user.setFitnessSetup(fitness.setup());
            if (fitness.preferences() != null) {
                user.setSportPreferences(fitness.preferences().stream().map(String::strip).distinct().toArray(String[]::new));
            }
            if (clear.contains(MeController.ProfileField.habitSessions)) user.setHabitSessions(null);
            else if (fitness.sessions() != null) user.setHabitSessions(fitness.sessions());
            if (clear.contains(MeController.ProfileField.habitMinutes)) user.setHabitMinutes(null);
            else if (fitness.minutes() != null) user.setHabitMinutes(fitness.minutes());
        }
        if (nickname != null) {
            user.setNickname(nickname);
        }
        if (avatar != null || clear.contains(MeController.ProfileField.avatar)) {
            user.setAvatar(clear.contains(MeController.ProfileField.avatar) ? null : avatar);
        }
        if (gender != null || clear.contains(MeController.ProfileField.gender)) {
            user.setGender(clear.contains(MeController.ProfileField.gender) ? null : gender);
        }
        if (birthYear != null || clear.contains(MeController.ProfileField.birthYear)) {
            user.setBirthYear(clear.contains(MeController.ProfileField.birthYear) ? null : birthYear);
        }
        if (clear.contains(MeController.ProfileField.birthDate)) {
            user.setBirthDate(null);
        } else if (birthDate != null) {
            user.setBirthDate(birthDate);
            user.setBirthYear(birthDate.getYear());
        } else if (user.getBirthDate() != null && !java.util.Objects.equals(
            user.getBirthDate().getYear(), user.getBirthYear())) {
            user.setBirthDate(null);
        }
        var savedAt = OffsetDateTime.now(ZoneOffset.UTC);
        if ((heightCm != null || clear.contains(MeController.ProfileField.heightCm))
            && (user.getHeightEnteredAt() == null || !savedAt.isBefore(user.getHeightEnteredAt()))) {
            user.setHeightCm(clear.contains(MeController.ProfileField.heightCm) ? null : heightCm);
            user.setHeightEnteredAt(savedAt);
        }
        if ((weightKg != null || clear.contains(MeController.ProfileField.weightKg))
            && (user.getWeightEnteredAt() == null || !savedAt.isBefore(user.getWeightEnteredAt()))) {
            user.setWeightKg(clear.contains(MeController.ProfileField.weightKg) ? null : weightKg);
            user.setWeightEnteredAt(savedAt);
        }
        user.setUpdatedAt(Times.nowUtc());
        users.save(user);
        return build(loadUser(userId));
    }

    @Transactional
    public Map<String, Object> updateGoals(UUID userId, Integer weeklySessions, Integer weeklyMinutes) {
        lockActiveUser(userId);
        UserGoal goal = goals.findById(userId).orElseGet(() -> {
            UserGoal g = new UserGoal();
            g.setUserId(userId);
            return g;
        });
        if (weeklySessions != null) goal.setWeeklySessions(weeklySessions);
        if (weeklyMinutes != null) goal.setWeeklyMinutes(weeklyMinutes);
        goal.setUpdatedAt(Times.nowUtc());
        goals.save(goal);
        return build(loadUser(userId));
    }

    public List<Map<String, Object>> listIdentities(UUID userId) {
        return identities.findByUserIdOrderByCreatedAtAsc(userId).stream()
            .map(item -> {
                Map<String, Object> out = new LinkedHashMap<String, Object>();
                out.put("type", item.getType());
                out.put("identifier", mask(item.getType(), item.getIdentifier()));
                out.put("verifiedAt", item.getVerifiedAt());
                out.put("createdAt", item.getCreatedAt());
                return out;
            })
            .toList();
    }

    private String mask(IdentityType type, String identifier) {
        return switch (type) {
            case phone -> Masks.phone(identifier);
            case email -> Masks.email(identifier);
            case wechat -> Masks.wechat(identifier);
            case google, apple -> "已关联";
        };
    }

    @Transactional
    public Map<String, Object> bindPhone(UUID userId, String phone, String code, Verification verification) {
        lockActiveUser(userId);
        assertMethodNotBound(userId, IdentityType.phone);
        codes.verifyTogether(securityProof(userId, verification),
            new RedisCodeService.Proof(RedisCodeService.Channel.sms, RedisCodeService.Scene.bind, phone, code));
        assertIdentifierFree(IdentityType.phone, phone, "该手机号已被其他账号绑定");
        try {
            UserIdentity identity = new UserIdentity();
            identity.setId(UUID.randomUUID());
            identity.setUserId(userId);
            identity.setType(IdentityType.phone);
            identity.setIdentifier(phone);
            identity.setVerifiedAt(Times.nowUtc());
            identity.setCreatedAt(Times.nowUtc());
            identities.save(identity);
        } catch (DataIntegrityViolationException e) {
            throw BizException.conflict("该手机号已被其他账号绑定");
        }
        return getMe(userId);
    }

    @Transactional
    public Map<String, Object> bindEmail(UUID userId, String email, String code) {
        lockActiveUser(userId);
        assertMethodNotBound(userId, IdentityType.email);
        codes.verify(RedisCodeService.Channel.email, RedisCodeService.Scene.bind, email, code);
        assertIdentifierFree(IdentityType.email, email, "该账号已被其他用户绑定");
        try {
            UserIdentity identity = new UserIdentity();
            identity.setId(UUID.randomUUID());
            identity.setUserId(userId);
            identity.setType(IdentityType.email);
            identity.setIdentifier(email);
            identity.setVerifiedAt(Times.nowUtc());
            identity.setCreatedAt(Times.nowUtc());
            identities.save(identity);
        } catch (DataIntegrityViolationException e) {
            throw BizException.conflict("该邮箱已被其他用户绑定");
        }
        return getMe(userId);
    }

    @Transactional
    public Map<String, Object> replacePhone(UUID userId, String phone, String code, Verification verification) {
        lockActiveUser(userId);
        var current = verifiedIdentity(userId, IdentityType.phone);
        if (current.getIdentifier().equals(phone)) throw BizException.badRequest("请填写不同于当前绑定的手机号");
        codes.verifyTogether(securityProof(userId, verification),
            new RedisCodeService.Proof(RedisCodeService.Channel.sms, RedisCodeService.Scene.bind, phone, code));
        assertIdentifierFree(IdentityType.phone, phone, "该手机号已被其他账号绑定");
        current.setIdentifier(phone);
        current.setVerifiedAt(Times.nowUtc());
        try {
            identities.saveAndFlush(current);
        } catch (DataIntegrityViolationException e) {
            throw BizException.conflict("该手机号已被其他账号绑定");
        }
        return getMe(userId);
    }

    @Transactional
    public Map<String, Object> bindWechat(UUID userId, String code, String client) {
        WechatGateway.WechatIdentity identity = wechat.exchange(code, client == null ? "app" : client);
        String identifier = identity.unionid() != null ? identity.unionid() : identity.openid();
        UserIdentity existing = identities.findByTypeAndIdentifier(IdentityType.wechat, identifier).orElse(null);
        if (existing != null) {
            if (existing.getUserId().equals(userId)) {
                return getMe(userId);
            }
            throw BizException.conflict("该微信已绑定其他账号");
        }
        try {
            UserIdentity identityRow = new UserIdentity();
            identityRow.setId(UUID.randomUUID());
            identityRow.setUserId(userId);
            identityRow.setType(IdentityType.wechat);
            identityRow.setIdentifier(identifier);
            identityRow.setVerifiedAt(Times.nowUtc());
            identityRow.setCreatedAt(Times.nowUtc());
            identities.save(identityRow);
        } catch (DataIntegrityViolationException e) {
            throw BizException.conflict("该微信已绑定其他账号");
        }
        return getMe(userId);
    }

    @Transactional
    public Map<String, Object> unbind(UUID userId, String type, Verification verification) {
        if (!"email".equals(type) && !"wechat".equals(type)) {
            throw BizException.badRequest("仅支持解绑邮箱或微信");
        }
        lockActiveUser(userId);
        long total = identities.countByUserId(userId);
        if (total <= 1) {
            throw BizException.badRequest("至少保留一种登录方式");
        }
        if ("email".equals(type)) verifySecurityCode(userId, verification);
        IdentityType identityType = IdentityType.valueOf(type);
        long deleted = identities.deleteByUserIdAndType(userId, identityType);
        if (deleted == 0) {
            throw BizException.badRequest("尚未绑定该账号");
        }
        return getMe(userId);
    }

    @Transactional
    public Map<String, Object> setPassword(UUID userId, String password, String oldPassword) {
        lockActiveUser(userId);
        UserCredential credential = credentials.findById(userId).orElse(null);
        if (credential != null) {
            if (oldPassword == null || oldPassword.isBlank()) {
                throw BizException.badRequest("请填写原密码");
            }
            if (!BCRYPT.matches(oldPassword, credential.getPasswordHash())) {
                throw BizException.badRequest("原密码不正确");
            }
        }
        if (credential == null) {
            credential = new UserCredential();
            credential.setUserId(userId);
        }
        savePassword(credential, password);
        return Map.of("ok", true);
    }

    @Transactional
    public Map<String, Object> recoverPassword(UUID userId, String password, Verification verification) {
        lockActiveUser(userId);
        UserCredential credential = credentials.findById(userId)
            .orElseThrow(() -> BizException.badRequest("该账号尚未设置密码"));
        verifySecurityCode(userId, verification);
        savePassword(credential, password);
        tokens.revokeAll(userId);
        return Map.of("ok", true);
    }

    private void savePassword(UserCredential credential, String password) {
        credential.setPasswordHash(BCRYPT.encode(password));
        credential.setUpdatedAt(Times.nowUtc());
        credentials.save(credential);
    }

    @Transactional
    public Map<String, Object> deleteAccount(UUID userId, String password, Verification verification) {
        User user = lockActiveUser(userId);
        UserCredential credential = credentials.findById(userId).orElse(null);
        if (credential != null) {
            if (password == null || password.isBlank()) {
                throw BizException.badRequest("请填写密码以确认注销");
            }
            if (!BCRYPT.matches(password, credential.getPasswordHash())) {
                throw BizException.badRequest("密码不正确");
            }
        } else {
            verifySecurityCode(userId, verification);
        }
        return deactivate(user);
    }

    @Transactional
    public Map<String, Object> deleteNativeAccount(UUID userId, IdentityType provider, String subject) {
        User user = lockActiveUser(userId);
        if (provider != IdentityType.apple && provider != IdentityType.google) throw BizException.badRequest("登录方式无效");
        var methods = identities.findByUserIdOrderByCreatedAtAsc(userId);
        if (credentials.existsById(userId) || methods.stream().anyMatch(i ->
                i.getType() == IdentityType.phone || i.getType() == IdentityType.email)) {
            throw BizException.conflict("请通过账号密码或验证码注销");
        }
        if (methods.stream().noneMatch(i -> i.getType() == provider && i.getIdentifier().equals(subject))) {
            throw BizException.unauthorized("登录身份与账号不匹配");
        }
        return deactivate(user);
    }

    private Map<String, Object> deactivate(User user) {
        UUID userId = user.getId();
        user.setStatus("deleted");
        user.setDeletedAt(Times.nowUtc());
        user.setUpdatedAt(Times.nowUtc());
        users.save(user);
        doorAccess.accountDeleted(userId);
        tokens.revokeAll(userId);
        identities.deleteByUserIdAndType(userId, IdentityType.phone);
        return Map.of("ok", true);
    }

    private void assertMethodNotBound(UUID userId, IdentityType type) {
        if (identities.findByUserIdOrderByCreatedAtAsc(userId).stream().anyMatch(id -> id.getType() == type)) {
            throw BizException.conflict("该账号已绑定此类登录方式");
        }
    }

    private void assertIdentifierFree(IdentityType type, String identifier, String phoneMessage) {
        if (identities.findByTypeAndIdentifier(type, identifier).isPresent()) {
            throw BizException.conflict(type == IdentityType.phone ? phoneMessage : "该账号已被其他用户绑定");
        }
    }
}
