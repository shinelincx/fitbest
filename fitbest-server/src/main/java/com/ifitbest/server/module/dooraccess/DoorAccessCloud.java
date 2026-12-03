package com.ifitbest.server.module.dooraccess;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigInteger;
import java.net.URI;
import java.net.URLEncoder;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.interfaces.RSAPrivateKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import javax.crypto.Cipher;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class DoorAccessCloud {
    record Site(UUID orgId, String authTeamNo, String departmentNo, String deviceSerial, boolean managed) {}
    record Token(String access, String refresh, Instant until) {
        boolean valid() { return Instant.now().plusSeconds(120).isBefore(until); }
    }
    record Result(int type, int operation, int status) {}

    static final class Failure extends RuntimeException {
        final int code;

        Failure(int code, String path) {
            super(message(code, path));
            this.code = code;
        }

        private static String message(int code, String path) {
            if (code == 400014 && path.equals("/issue/v1/authorityConfig/page")) {
                return "海康查询权限组失败（400014），请核对海康应用编号（appNo）";
            }
            if (code == 120002 && path.equals("/issue/v1/authorityConfig/add")) {
                return "海康创建权限组失败（120002），请核对已启用的入口门点";
            }
            if (code != 400024) return "海康接口错误 " + code;
            String operation = switch (path) {
                case "/auth/exchangeAppToken" -> "获取应用访问凭证";
                case "/auth/third/saas/getSaasAccessToken" -> "获取授权团队访问凭证";
                case "/auth/third/saas/refreshSaasAccessToken" -> "刷新授权团队访问凭证";
                default -> "接口调用";
            };
            return "海康" + operation + "失败（400024），该接口不支持当前应用类型";
        }
    }

    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();
    private final boolean enabled;
    private final String base;
    private final String key;
    private final String secret;
    private final String developerToken;
    private final String applicationNo;
    private final boolean encrypted;
    private final Map<UUID, Site> sites;
    private final JdbcTemplate db;
    private final DoorAccessSettings settings;
    private final Map<String, Token> teams = new HashMap<>();
    private Token app;
    private UUID revision;
    private DoorAccessSettings.Credentials current;

    DoorAccessCloud(ObjectMapper json, JdbcTemplate db, DoorAccessSettings settings,
                    @Value("${FITBEST_DOOR_ACCESS_ENABLED:false}") boolean enabled,
                    @Value("${FITBEST_DOOR_ACCESS_SITES:}") String sitesJson,
                    @Value("${FITBEST_HIKIOT_API_BASE:https://open-api.hikiot.com}") String base,
                    @Value("${FITBEST_HIKIOT_APP_KEY:}") String key,
                    @Value("${FITBEST_HIKIOT_APP_SECRET:}") String secret,
                    @Value("${FITBEST_HIKIOT_DEVELOPER_TOKEN:}") String developerToken,
                    @Value("${FITBEST_HIKIOT_ENCRYPTED:true}") boolean encrypted,
                    @Value("${FITBEST_HIKIOT_APP_NO:}") String applicationNo) throws IOException {
        this.json = json;
        this.db = db;
        this.settings = settings;
        this.enabled = enabled;
        this.base = base.replaceAll("/+$", "");
        this.key = key;
        this.secret = secret;
        this.developerToken = developerToken;
        this.applicationNo = applicationNo.trim();
        this.encrypted = encrypted;
        sites = sitesJson.isBlank() ? Map.of() : json.readValue(sitesJson, new TypeReference<Map<UUID, Site>>() {});
        var serials = new HashSet<String>();
        var organizations = new HashMap<String, UUID>();
        var organizationTeams = new HashMap<UUID, String>();
        for (Site site : sites.values()) {
            if (!site.managed()) continue;
            if (site.orgId() == null || !identifier(site.authTeamNo()) || !identifier(site.departmentNo())
                || !identifier(site.deviceSerial()) || !serials.add(site.deviceSerial())) {
                throw new IllegalArgumentException("门禁设备映射无效或重复");
            }
            UUID org = organizations.putIfAbsent(site.authTeamNo(), site.orgId());
            String team = organizationTeams.putIfAbsent(site.orgId(), site.authTeamNo());
            if ((org != null && !org.equals(site.orgId())) || (team != null && !team.equals(site.authTeamNo()))) {
                throw new IllegalArgumentException("Fitbest 组织与海康团队须一一映射");
            }
        }
    }

    boolean enabled() {
        var configured = settings.application();
        if (configured != null) return configured.enabled();
        return enabled && !key.isBlank() && !secret.isBlank() && !developerToken.isBlank();
    }

    boolean configured(UUID gym, UUID org) {
        if (!bound(gym, org, null).isEmpty()) return true;
        if (teamRecorded(org) || internalApplication()) return false;
        Site site = sites.get(gym);
        return site != null && site.managed() && org.equals(site.orgId());
    }

    Site site(UUID gym, UUID org) {
        return site(gym, org, null, null);
    }

    Site site(UUID gym, UUID org, UUID device, String previousSerial) {
        var bound = bound(gym, org, device);
        Site legacy = device == null ? sites.get(gym) : null;
        if (legacy != null && (!legacy.managed() || !org.equals(legacy.orgId()))) legacy = null;
        String targetSerial = previousSerial != null ? previousSerial : legacy == null ? null : legacy.deviceSerial();
        if (targetSerial != null) bound = bound.stream().filter(site -> targetSerial.equals(site.deviceSerial())).toList();
        if (bound.size() == 1) return bound.get(0);
        if (legacy != null && legacy.deviceSerial().equals(targetSerial)
            && !teamRecorded(org) && !internalApplication()) return legacy;
        throw new IllegalStateException("请选择已配置且启用的门禁设备");
    }

    private List<Site> bound(UUID gym, UUID org, UUID device) {
        return db.query("""
            SELECT t.auth_team_no,t.department_no,d.serial FROM door_access_devices d
            JOIN door_access_teams t ON t.org_id=d.org_id AND t.auth_team_no=d.auth_team_no
            WHERE d.gym_id=? AND d.org_id=? AND d.enabled AND d.managed AND t.enabled
              AND (?::uuid IS NULL OR d.id=?)
            """, (rs, row) -> new Site(org, rs.getString(1), rs.getString(2), rs.getString(3), true),
            gym, org, device, device);
    }

    private boolean teamRecorded(UUID org) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS (SELECT 1 FROM door_access_teams WHERE org_id=?)",
            Boolean.class, org));
    }

    Map<UUID, Site> legacySites(UUID org) {
        return sites.entrySet().stream().filter(entry -> org.equals(entry.getValue().orgId()) && entry.getValue().managed())
            .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    }

    Site organizationSite(UUID gym, UUID org) {
        return bound(gym, org, null).stream().findFirst().orElseGet(() -> site(gym, org));
    }

    boolean compatibleAppKey(String candidate) {
        if (candidate == null || candidate.isBlank()) return true;
        var stored = settings.application();
        String existing = stored == null ? key : stored.credentials().appKey();
        return existing.isBlank() || candidate.strip().equals(existing);
    }

    boolean internalApplication() {
        var stored = settings.application();
        return stored != null && stored.credentials().internal();
    }

    UUID reservationApplicationRevision() {
        var app = settings.application();
        return app != null && app.enabled() && app.credentials().internal() ? app.revision() : null;
    }

    synchronized String verifyTeam(String team, String department) {
        useSettings();
        if (!current.internal()) {
            teams.remove(team);
            getTeam(team);
            return department;
        }
        String appToken = getApp().access();
        String root = internalDepartment(appToken, "");
        var member = call("GET", "/team/v1/person/page",
            Map.of("departNo", root, "hasLeafDepart", true, "page", 1, "size", 1),
            appToken, current.developerToken(), current.encrypted()).path("data").path(0);
        if (member.path("teamNo").asText().isBlank()) {
            throw new IllegalStateException("无法核实内部应用所属团队，请检查该应用的团队成员查询权限");
        }
        if (!team.equals(member.path("teamNo").asText())) {
            throw new IllegalStateException("当前内部自建应用所属团队与填写的团队编号不一致");
        }
        if (department.isBlank() || department.equals(root)) return root;
        if (!department.equals(internalDepartment(appToken, department))) {
            throw new IllegalStateException("海康返回的部门编号与填写值不一致");
        }
        return department;
    }

    private String internalDepartment(String appToken, String department) {
        return requireId(call("GET", "/team/v1/depart/getDepartDetail", Map.of("departNo", department),
            appToken, null, current.encrypted()).path("data").path("departNo"));
    }

    JsonNode devices(String team, int page) {
        return business(new Site(null, team, null, null, false), "GET", "/device/v1/page", Map.of("page", page, "size", 50));
    }

    JsonNode deviceInfo(String team, String serial) {
        return business(new Site(null, team, null, null, false), "GET", "/device/v1/info", Map.of("deviceSerial", serial))
            .path("data");
    }

    String control(String team, String serial, int door, int channel, String command, String controlType) {
        var payload = new java.util.LinkedHashMap<String, Object>(Map.of("cmd", command, "doorNo", door, "channelNo", channel));
        if (controlType != null) payload.put("controlType", controlType);
        return requireId(business(new Site(null, team, null, null, false), "POST",
            "/device/direct/v1/doorControl/remoteControlDoor", Map.of("deviceSerial", serial, "payload", payload))
            .path("data").path("traceId"));
    }

    JsonNode events(String team, List<String> serials, String from, String to, int page) {
        return business(new Site(null, team, null, null, false), "POST", "/issue/v1/event/person/page",
            Map.of("deviceSerials", serials, "startDate", from, "endDate", to, "page", page, "size", 20));
    }

    String person(Site site, UUID user, String name, String phone) {
        String job = user.toString().replace("-", "");
        var matches = people(site, phone);
        if (!matches.isEmpty()) {
            if (matches.size() == 1 && job.equals(matches.get(0).path("jobNumber").asText())) {
                return requireId(matches.get(0).path("personNo"));
            }
            throw new IllegalStateException("海康已存在该手机号，需核对人员归属");
        }
        return requireId(business(site, "POST", "/team/v1/person/add", Map.of(
            "personName", providerName(name), "departNo", site.departmentNo(), "phone", phone, "jobNumber", job))
            .path("data").path("personNo"));
    }

    String confirmPerson(Site site, String phone, String person) {
        var matches = people(site, phone);
        if (matches.size() != 1 || !person.equals(matches.get(0).path("personNo").asText())) {
            throw new IllegalStateException("海康人员与账号的已验证手机号不匹配");
        }
        if (!credentials(site, person).isEmpty()) {
            throw new IllegalStateException("该人员已有海康凭证，需先核对现有授权及迁移范围");
        }
        return requireId(matches.get(0).path("personNo"));
    }

    private JsonNode people(Site site, String phone) {
        var response = business(site, "GET", "/team/v1/person/page",
            Map.of("page", 1, "size", 20, "departNo", site.departmentNo(), "phone", phone));
        var matches = response.path("data");
        if (!matches.isArray()) throw new IllegalStateException("海康人员查询格式异常");
        return matches;
    }

    List<JsonNode> credentials(Site site, String person) {
        var rows = business(site, "GET", "/team/v1/person/listIdentifications", Map.of("personNo", person)).path("data");
        if (!rows.isArray()) throw new IllegalStateException("海康凭证查询格式异常");
        var result = new ArrayList<JsonNode>();
        rows.forEach(result::add);
        return result;
    }

    void addCredential(Site site, String person, int type, String content) {
        if (!business(site, "POST", "/team/v1/person/addIdentification",
            Map.of("personNo", person, "type", type, "content", content)).path("data").asBoolean()) {
            throw new IllegalStateException("海康未确认录入凭证");
        }
    }

    void deleteCredential(Site site, String id) {
        try {
            if (!business(site, "POST", "/team/v1/person/deleteIdentification",
                Map.of("id", new BigInteger(id))).path("data").asBoolean()) {
                throw new IllegalStateException("海康未确认删除凭证");
            }
        } catch (Failure e) {
            if (e.code != 150403) throw e;
        }
    }


    String group(Site site, UUID grant, String person) {
        return group(site, grant, person, null);
    }

    String group(Site site, UUID grant, String person, String timePlan) {
        String target = permissionTarget(site);
        String existing = findGroup(site, grant);
        if (existing == null) {
            var fields = new HashMap<String, Object>(Map.of(
                "configName", groupName(grant), "configDesc", "Fitbest " + grant, "selectSubjectType", 1,
                "persons", List.of(Map.of("type", 1, "id", person)),
                "devices", List.of(Map.of("type", 1, "id", target))));
            if (timePlan != null) fields.put("timePlanId", new BigInteger(timePlan));
            existing = requireNumericId(business(site, "POST", "/issue/v1/authorityConfig/add", fields).path("data"));
        }
        if (timePlan != null) verifyReservationGroup(site, existing, person, timePlan, target);
        return existing;
    }

    String permissionTarget(Site site) {
        Integer door = db.queryForObject("""
            SELECT CASE WHEN count(*)=1 THEN min(p.door_no) END FROM door_access_points p
            JOIN door_access_devices d ON d.id=p.device_id
            WHERE d.org_id=? AND d.auth_team_no=? AND d.serial=? AND d.enabled AND d.managed AND p.enabled
            """, Integer.class, site.orgId(), site.authTeamNo(), site.deviceSerial());
        return door == null ? site.deviceSerial() : site.deviceSerial() + "-" + door;
    }

    private void verifyReservationGroup(Site site, String groupId, String person, String timePlan, String target) {
        var detail = business(site, "GET", "/issue/v1/authorityConfig/detail", Map.of("id", groupId)).path("data");
        var devices = detail.path("deviceResponseVOList");
        var persons = detail.path("personResponseVOList");
        var subject = persons.path(0);
        if (!timePlan.equals(detail.path("timePlanId").asText())
            || !devices.isArray() || devices.size() != 1 || !target.equals(devices.path(0).path("deviceSerial").asText())
            || !persons.isArray() || persons.size() != 1
            || !person.equals(subject.path("personNo").asText(subject.path("subjectNo").asText()))) {
            deleteGroup(site, groupId);
            throw new IllegalStateException("海康权限组与该次预约的人员、入口或时间窗不匹配");
        }
    }

    record ReservationPlan(String id, String holidayId) {}

    ReservationPlan reservationPlan(Site site, java.time.LocalDateTime start, java.time.LocalDateTime end) {
        if (!internalApplication()) throw new IllegalStateException("当前海康应用无法新建预约时间计划");
        String fingerprint = UUID.nameUUIDFromBytes((site.authTeamNo() + "|" + start + "|" + end)
            .getBytes(StandardCharsets.UTF_8)).toString().replace("-", "").substring(0, 20);
        String name = "FB-R-" + fingerprint;
        String plans = "/time/v1/plan";
        String holidays = plans + "/holiday/group";
        var dates = reservationDates(start, end);
        String plan = reservationResource(site, plans, "timePlanName", name);
        if (plan == null) {
            String holiday = reservationResource(site, holidays, "holidayGroupName", name);
            if (holiday == null) {
                business(site, "POST", holidays + "/add", Map.of("holidayGroupName", name,
                    "holidayGroupDesc", "Fitbest booking", "holidayList", holidayPayload(dates)));
                holiday = reservationResource(site, holidays, "holidayGroupName", name);
            }
            if (holiday == null) throw new IllegalStateException("海康节假日组尚未返回可核对记录");
            var closedWeekdays = new ArrayList<Map<String, Object>>(7);
            for (int day = 1; day <= 7; day++) {
                closedWeekdays.add(Map.of("weekday", day, "periodList", List.of()));
            }
            plan = requireNumericId(business(site, "POST", plans + "/add", Map.of("timePlanName", name,
                "timePlanDesc", "Fitbest booking", "timePlanHolidayGroupId", new BigInteger(holiday),
                "timePlanWorkdayDTOList", closedWeekdays)).path("data"));
        }
        var detail = business(site, "GET", plans + "/detail", Map.of("id", plan, "showDetail", true)).path("data");
        var weekdays = detail.path("timePlanWorkdayVOList");
        var actual = detail.path("timePlanHolidayGroupVO").path("holidayList");
        if (!name.equals(detail.path("timePlanName").asText()) || detail.path("isDefault").asInt(-1) != 0
            || !weekdays.isArray() || !actual.isArray() || actual.size() != dates.size()) {
            throw new IllegalStateException("海康时间计划无法核对为单次预约窗口");
        }
        for (var weekday : weekdays) {
            if (!weekday.path("periodList").isArray() || !weekday.path("periodList").isEmpty()) {
                throw new IllegalStateException("海康预约时间计划包含循环时段");
            }
        }
        for (var expected : dates) {
            boolean found = false;
            for (var day : actual) {
                if (day.path("holidayStartDate").asText().equals(expected.get("holidayStartDate"))
                    && day.path("holidayEndDate").asText().equals(expected.get("holidayEndDate"))) {
                    var period = day.path("periodList");
                    found = period.isArray() && period.size() == 1 &&
                        samePeriod(period.path(0), (String) expected.get("start"), (String) expected.get("end"));
                }
            }
            if (!found) throw new IllegalStateException("海康实际时间计划与预约时段不一致");
        }
        return new ReservationPlan(plan, requireNumericId(detail.path("timePlanHolidayGroupVO").path("id")));
    }

    void deleteReservationPlan(UUID org, String team, String plan, String holiday) {
        var site = new Site(org, team, null, null, false);
        deletePlanResource(site, "/time/v1/plan/del", plan);
        deletePlanResource(site, "/time/v1/plan/holiday/group/del", holiday);
    }

    private void deletePlanResource(Site site, String path, String id) {
        try {
            business(site, "POST", path, Map.of("id", new BigInteger(id)));
        } catch (Failure failure) {
            if (failure.code != 206003) throw failure;
        }
    }

    private static boolean samePeriod(JsonNode actual, String start, String end) {
        try {
            return java.time.LocalTime.parse(actual.path("startTime").asText()).equals(java.time.LocalTime.parse(start))
                && java.time.LocalTime.parse(actual.path("endTime").asText()).equals(java.time.LocalTime.parse(end));
        } catch (java.time.format.DateTimeParseException e) {
            return false;
        }
    }

    private static List<Map<String, Object>> reservationDates(java.time.LocalDateTime start,
                                                               java.time.LocalDateTime end) {
        // The device plan is expressed in local calendar days.
        var dates = new ArrayList<Map<String, Object>>();
        var format = java.time.format.DateTimeFormatter.ofPattern("HH:mm:ss");
        while (start.isBefore(end)) {
            var nextDay = start.toLocalDate().plusDays(1).atStartOfDay();
            String from = start.format(format);
            String to = end.isBefore(nextDay) ? end.format(format) : "23:59:59";
            String date = start.toLocalDate().toString();
            dates.add(Map.of("holidayName", "Fitbest " + date, "holidayStartDate", date, "holidayEndDate", date,
                "start", from, "end", to));
            start = nextDay;
        }
        return dates;
    }

    private static List<Map<String, Object>> holidayPayload(List<Map<String, Object>> dates) {
        return dates.stream().map(date -> Map.<String, Object>of("holidayName", date.get("holidayName"),
            "holidayStartDate", date.get("holidayStartDate"), "holidayEndDate", date.get("holidayEndDate"),
            "periodList", List.of(Map.of("startTime", date.get("start"), "endTime", date.get("end"))))).toList();
    }

    private String reservationResource(Site site, String path, String nameKey, String name) {
        var rows = business(site, "GET", path + "/list", Map.of()).path("data");
        if (!rows.isArray()) throw new IllegalStateException("海康时间计划列表格式异常");
        String found = null;
        for (var row : rows) {
            if (!name.equals(row.path(nameKey).asText())) continue;
            if (found != null) throw new IllegalStateException("海康存在重复的预约时间计划");
            found = requireNumericId(row.path("id"));
        }
        return found;
    }

    JsonNode reservationEvents(Site site, String target, String person, String from, String to, int page) {
        var filters = new HashMap<String, Object>(Map.of("personNos", List.of(person), "authResults", List.of(1),
            "accessTypes", List.of(2, 4), "startDate", from, "endDate", to, "page", page, "size", 20));
        if (target.equals(site.deviceSerial())) filters.put("deviceSerials", List.of(target));
        else filters.put("deviceSerial", target);
        return business(site, "POST", "/issue/v1/event/person/page", filters);
    }

    String findGroup(Site site, UUID grant) {
        String name = groupName(grant);
        String legacyName = "FB-" + name.substring(2);
        String description = "Fitbest " + grant;
        for (int page = 1; ; page++) {
            var response = business(site, "GET", "/issue/v1/authorityConfig/page", Map.of("page", page, "size", 50));
            var rows = response.path("data");
            if (!rows.isArray()) throw new IllegalStateException("海康配置查询格式异常");
            for (var row : rows) {
                String actualName = row.path("configName").asText();
                if (description.equals(row.path("configDesc").asText()) && (name.equals(actualName) || legacyName.equals(actualName))) {
                    return requireNumericId(row.path("id"));
                }
            }
            if (rows.isEmpty() || rows.size() < 50 || page * 50 >= response.path("count").asInt(Integer.MAX_VALUE)) break;
            if (page == 100) throw new IllegalStateException("海康权限组查询超过范围");
        }
        return null;
    }

    private static String groupName(UUID grant) {
        return "FB" + grant.toString().replace("-", "").substring(0, 16);
    }

    void deleteGroup(Site site, String id) {
        try {
            business(site, "GET", "/issue/v1/authorityConfig/delete", Map.of("id", id));
        } catch (Failure e) {
            if (e.code != 120501) throw e;
        }
    }

    String issue(Site site) {
        return requireId(business(site, "POST", "/issue/v1/issuedJob/manualIssue",
            Map.of("issueType", 0, "deviceScope", 1, "deviceSerials", List.of(site.deviceSerial()))).path("data"));
    }

    boolean faceInstalled(Site site, String person, String photo) {
        String target = permissionTarget(site);
        for (var row : personPermissions(site, person, target)) {
            var face = row.path("faceVO");
            if (!isDevicePerson(row, site, person, target) || face.path("infoStatus").asInt() != 2
                || face.path("isSending").asBoolean() || !photo.equals(face.path("dataTypeDetail").asText())) continue;
            for (var door : row.path("doorVOList")) {
                if (target.equals(door.path("resourceSerial").asText())) return true;
            }
        }
        return false;
    }

    JsonNode installedReservationPermission(Site site, String person, String planId) {
        var match = verifiedReservationDoor(site, person);
        return match != null && hasPlan(match.plans(), planId) ? match.person() : null;
    }

    boolean reservationPlanRemoved(Site site, String person, String planId) {
        var match = verifiedReservationDoor(site, person);
        if (match == null || match.plans().isEmpty() || hasPlan(match.plans(), planId)) return false;
        for (var remaining : match.plans()) {
            if (!remaining.asText().matches("[1-9][0-9]{0,19}")) return false;
        }
        return true;
    }

    private record VerifiedReservationDoor(JsonNode person, JsonNode plans) {}

    private VerifiedReservationDoor verifiedReservationDoor(Site site, String person) {
        if (person == null) return null;
        String target = permissionTarget(site);
        if (target.equals(site.deviceSerial())) return null;
        VerifiedReservationDoor confirmed = null;
        for (var row : personPermissions(site, person, target)) {
            if (!isDevicePerson(row, site, person, target)) continue;
            for (var door : row.path("doorVOList")) {
                if (!target.equals(door.path("resourceSerial").asText())) continue;
                var plans = door.path("timePlanIds");
                if (confirmed != null || door.path("infoStatus").asInt() != 2
                    || !door.path("isValid").asBoolean() || !door.path("isSupport").asBoolean()
                    || !door.path("isSending").isBoolean() || door.path("isSending").asBoolean()
                    || !door.path("waitIssue").isBoolean() || door.path("waitIssue").asBoolean()
                    || !plans.isArray()) return null;
                confirmed = new VerifiedReservationDoor(row, plans);
            }
        }
        return confirmed;
    }

    private static boolean hasPlan(JsonNode plans, String expected) {
        for (var plan : plans) {
            if (expected.equals(plan.asText())) return true;
        }
        return false;
    }

    private List<JsonNode> personPermissions(Site site, String person, String target) {
        var devices = target.equals(site.deviceSerial()) ? List.of(target) : List.of(site.deviceSerial(), target);
        var rows = business(site, "POST", "/issue/v1/personDevice/page", Map.of(
            "personNos", List.of(person), "deviceSerials", devices, "page", 1, "size", 20)).path("data");
        if (!rows.isArray()) return List.of();
        var result = new ArrayList<JsonNode>();
        rows.forEach(result::add);
        return result;
    }

    private static boolean isDevicePerson(JsonNode row, Site site, String person, String target) {
        String serial = row.path("deviceSerial").asText();
        return person.equals(row.path("personNo").asText()) && (site.deviceSerial().equals(serial) || target.equals(serial))
            && row.path("userVO").path("infoStatus").asInt() == 2;
    }

    List<Result> batch(Site site, String batch, String person) {
        var result = new ArrayList<Result>();
        String target = permissionTarget(site);
        for (int page = 1; ; page++) {
            var response = business(site, "POST", "/issue/v1/issuedJob/batchDetailPage",
                Map.of("batchNo", batch, "page", page, "size", 50));
            var rows = response.path("data");
            if (!rows.isArray()) throw new IllegalStateException("海康下发结果格式异常");
            for (var row : rows) {
                String serial = row.path("deviceSerial").asText();
                if (person.equals(row.path("personNo").asText()) && (site.deviceSerial().equals(serial) || target.equals(serial))) {
                    result.add(new Result(row.path("dataType").asInt(), row.path("operateType").asInt(), row.path("sendStatus").asInt()));
                }
            }
            if (rows.isEmpty() || rows.size() < 50 || page * 50 >= response.path("count").asInt(Integer.MAX_VALUE)) return result;
            if (page == 100) throw new IllegalStateException("海康批次查询超过范围");
        }
    }

    private synchronized JsonNode business(Site site, String method, String path, Map<String, ?> fields) {
        useSettings();
        if ("/issue/v1/authorityConfig/page".equals(path)) {
            String appNo = current.appNo();
            if (!appNo.matches("[A-Za-z0-9_-]{1,64}")) {
                throw new IllegalStateException("请在海康应用配置中填写海康应用编号（appNo）");
            }
            var query = new HashMap<String, Object>(fields);
            query.put("appNo", appNo);
            fields = query;
        }
        String userToken;
        if (current.internal()) {
            if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM door_access_teams WHERE auth_team_no=? AND enabled)
                """, Boolean.class, site.authTeamNo()))) {
                throw new IllegalStateException("请先校验并启用内部自建应用所属的海康团队");
            }
            userToken = current.developerToken();
        } else {
            userToken = getTeam(site.authTeamNo());
        }
        return call(method, path, fields, getApp().access(), userToken, current.encrypted());
    }

    private void useSettings() {
        var stored = settings.application();
        if (stored != null && !stored.enabled()) throw new IllegalStateException("海康应用已停用");
        UUID desiredRevision = stored == null ? null : stored.revision();
        if (current == null || !java.util.Objects.equals(revision, desiredRevision)) {
            app = null;
            teams.clear();
            revision = desiredRevision;
            current = stored == null ? new DoorAccessSettings.Credentials(key, secret, developerToken, encrypted, false, applicationNo)
                : stored.credentials();
        }
        if (current.appKey().isBlank() || current.appSecret().isBlank() || current.developerToken().isBlank()) {
            throw new IllegalStateException("海康应用配置未完成");
        }
    }

    private Token getApp() {
        if (app == null || !app.valid()) {
            var data = call("POST", "/auth/exchangeAppToken", Map.of("appKey", current.appKey(), "appSecret", current.appSecret()),
                null, null, false).path("data");
            app = token(data, "appAccessToken", "refreshAppToken", Duration.ofHours(1));
        }
        return app;
    }

    private String getTeam(String team) {
        Token token = teams.get(team);
        if (token == null || !token.valid()) {
            String path = "/auth/third/saas/getSaasAccessToken";
            Map<String, ?> fields = Map.of("authTeamNo", team);
            if (token != null && !token.refresh().isBlank()) {
                path = "/auth/third/saas/refreshSaasAccessToken";
                fields = Map.of("authTeamNo", team, "saasAccessToken", token.access(), "refreshSaasAccessToken", token.refresh());
            }
            var data = call("POST", path, fields, getApp().access(), current.developerToken(), current.encrypted()).path("data");
            token = token(data, "saasAccessToken", "refreshSaasAccessToken", Duration.ofDays(1));
            teams.put(team, token);
        }
        return token.access();
    }

    private static Token token(JsonNode data, String name, String refresh, Duration unit) {
        String access = data.path(name).asText();
        int count = data.path("expiresIn").asInt();
        if (access.isBlank() || count < 1 || count > 365) throw new IllegalStateException("海康访问凭证格式异常");
        return new Token(access, data.path(refresh).asText(), Instant.now().plus(unit.multipliedBy(count)));
    }

    private JsonNode call(String method, String path, Map<String, ?> fields, String app, String team, boolean encrypt) {
        try {
            HttpRequest.Builder request;
            if ("GET".equals(method)) {
                String query = fields.entrySet().stream().sorted(Map.Entry.comparingByKey())
                    .map(e -> e.getKey() + "=" + e.getValue()).collect(Collectors.joining("&"));
                if (encrypt && !query.isEmpty()) query = "querySecret=" + encode(rsa(true, query));
                request = HttpRequest.newBuilder(URI.create(base + path + (query.isEmpty() ? "" : "?" + query))).GET();
            } else {
                String body = json.writeValueAsString(fields);
                if (encrypt) body = json.writeValueAsString(Map.of("bodySecret", rsa(true, body)));
                request = HttpRequest.newBuilder(URI.create(base + path)).POST(HttpRequest.BodyPublishers.ofString(body));
            }
            request.timeout(Duration.ofSeconds(8)).header("Content-Type", "application/json");
            if (app != null) request.header("App-Access-Token", app);
            if (team != null) request.header("User-Access-Token", team);
            var response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw new IllegalStateException("海康接口 HTTP " + response.statusCode());
            var result = json.readTree(response.body());
            int code = result.path("code").asInt(-1);
            if (code != 0) throw new Failure(code, path);
            if (encrypt && result.path("data").isTextual() && !result.path("data").asText().isBlank()) {
                ((com.fasterxml.jackson.databind.node.ObjectNode) result)
                    .set("data", json.readTree(rsa(false, result.path("data").asText())));
            }
            return result;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("海康接口调用已中断");
        } catch (IOException | GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("海康接口连接或加解密失败");
        }
    }

    private String rsa(boolean encrypt, String value) throws GeneralSecurityException {
        var pk = (RSAPrivateKey) KeyFactory.getInstance("RSA")
            .generatePrivate(new PKCS8EncodedKeySpec(Base64.getMimeDecoder().decode(current.appSecret())));
        int modulusBytes = (pk.getModulus().bitLength() + 7) / 8;
        var cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding");
        cipher.init(encrypt ? Cipher.ENCRYPT_MODE : Cipher.DECRYPT_MODE, pk);
        var input = encrypt ? encode(value).getBytes(StandardCharsets.UTF_8) : Base64.getDecoder().decode(value);
        int chunk = encrypt ? modulusBytes - 11 : modulusBytes;
        var output = new ByteArrayOutputStream();
        for (int start = 0; start < input.length; start += chunk) {
            output.writeBytes(cipher.doFinal(input, start, Math.min(chunk, input.length - start)));
        }
        return encrypt ? Base64.getEncoder().encodeToString(output.toByteArray())
            : URLDecoder.decode(output.toString(StandardCharsets.UTF_8), StandardCharsets.UTF_8);
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    static String requireId(JsonNode node) {
        String id = node.asText();
        if (!identifier(id) && !id.matches("[A-Za-z0-9_:-]{65,128}")) throw new IllegalStateException("海康返回的标识无效");
        return id;
    }

    static String requireNumericId(JsonNode node) {
        String id = node.asText();
        if (!id.matches("[1-9][0-9]{0,30}")) throw new IllegalStateException("海康返回的凭证或配置编号无效");
        return id;
    }

    private static boolean identifier(String id) {
        return id != null && id.matches("[A-Za-z0-9_:-]{1,64}");
    }

    private static String providerName(String name) {
        if (name == null || name.isBlank()) return "Fitbest";
        var result = new StringBuilder();
        int length = 0;
        for (int offset = 0; offset < name.length(); ) {
            int cp = name.codePointAt(offset);
            var value = new String(Character.toChars(cp));
            length += value.getBytes(StandardCharsets.UTF_8).length;
            if (length > 32) break;
            result.append(value);
            offset += value.length();
        }
        return result.toString();
    }
}
