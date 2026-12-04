package com.ifitbest.server.common.auth;

import java.util.Map;
import java.util.UUID;

import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.config.FitbestProperties;
import com.ifitbest.server.infra.persistence.UserRepo;
import com.ifitbest.server.infra.persistence.UserSessionRepo;
import com.ifitbest.server.common.util.Times;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * 用户端认证拦截器（对应 NestJS JwtAuthGuard）：
 * 按 @Authed / @OptionalUser 注解驱动；错误文案与原实现一致。
 */
@Component
public class UserAuthInterceptor implements HandlerInterceptor {

    public static final String ATTR_USER_ID = "fitbest.userId";
    public static final String ATTR_CM_SESSION_ID = "fitbest.cmSessionId";

    private final JwtCodec jwt;
    private final FitbestProperties props;
    private final UserRepo users;
    private final UserSessionRepo sessions;

    public UserAuthInterceptor(JwtCodec jwt, FitbestProperties props, UserRepo users, UserSessionRepo sessions) {
        this.jwt = jwt;
        this.props = props;
        this.users = users;
        this.sessions = sessions;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!(handler instanceof HandlerMethod hm)) {
            return true;
        }
        boolean authed = AnnotatedElementUtils.hasAnnotation(hm.getBeanType(), Authed.class)
            || hm.hasMethodAnnotation(Authed.class);
        boolean optional = hm.hasMethodAnnotation(OptionalUser.class)
            || AnnotatedElementUtils.hasAnnotation(hm.getBeanType(), OptionalUser.class);
        if (!authed && !optional) {
            return true;
        }

        String token = bearer(request);
        if (token == null) {
            if (optional) {
                return true;
            }
            throw BizException.unauthorized("请先登录");
        }
        UUID userId;
        UUID cmSessionId;
        try {
            Map<String, Object> claims = jwt.verify(token, JwtCodec.TYP_ACCESS, props.getJwt().getAccessSecret());
            userId = UUID.fromString(String.valueOf(claims.get("sub")));
            cmSessionId = claims.get("cmSid") == null ? null : UUID.fromString(String.valueOf(claims.get("cmSid")));
        } catch (Exception e) {
            if (optional) {
                return true;
            }
            throw BizException.unauthorized("登录已过期，请重新登录");
        }
        if (!users.existsByIdAndStatus(userId, "active")) {
            if (optional) {
                return true;
            }
            throw BizException.unauthorized("登录已过期，请重新登录");
        }
        if (cmSessionId != null) {
            String path = request.getServletPath();
            String method = request.getMethod();
            boolean allowed = ("GET".equals(method) && "/api/v1/me".equals(path))
                || ("PATCH".equals(method) && "/api/v1/integrations/lefu-cm/member-profile".equals(path))
                || ("POST".equals(method) && ("/api/v1/integrations/lefu-cm/member-binding".equals(path)
                    || "/api/v1/auth/logout".equals(path)));
            if (!allowed) {
                if (optional) return true;
                throw BizException.forbidden("CM 设备会话无权访问此接口");
            }
            var session = sessions.findById(cmSessionId).orElse(null);
            if (session == null || session.getCmDeviceSn() == null || !session.getUserId().equals(userId)
                || session.getRevokedAt() != null || !session.getExpiresAt().isAfter(Times.nowUtc())) {
                throw BizException.unauthorized("设备登录已失效，请重新扫码");
            }
            request.setAttribute(ATTR_CM_SESSION_ID, cmSessionId);
        }
        request.setAttribute(ATTR_USER_ID, userId.toString());
        return true;
    }

    public static String bearer(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        return header != null && header.startsWith("Bearer ") ? header.substring(7) : null;
    }
}
