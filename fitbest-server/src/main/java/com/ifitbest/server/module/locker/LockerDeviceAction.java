package com.ifitbest.server.module.locker;

import static com.ifitbest.server.common.error.BizException.badRequest;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;

enum LockerDeviceAction {
    CABINET_INFO("查看柜机资料", "/cabinet/get", true, "{}"),
    HOURS("查看柜机可用时间", "/cabinet/timelimitd/list", true, "{}"),
    DEVICE_USERS("查询柜机用户", "/user/list", true, "{}"),
    USER_BOXES("查询柜机用户绑定", "/user/bind/list", true, "{\"userId\":\"\"}"),
    OPEN("开箱", "/box/open"),
    LOCK("锁定箱格", "/box/lock"),
    UNLOCK("解锁箱格", "/box/unlock"),
    CLEAR("清箱", "/box/clear"),
    CABINET_PROFILE("设置柜机资料", "/cabinet/update", false,
        "{\"systemName\":\"\",\"cabinetName\":\"\",\"companyName\":\"\",\"companyPhone\":\"\"}"),
    CABINET_STATE("启用或禁用柜机", "/cabinet/update/state", false, "{\"state\":\"0\"}"),
    REBOOT("重启柜机", "/device/reboot", false, "{}"),
    SET_TIME("校准柜机时间", "/device/update/time", false, "{\"date\":0}"),
    DEVICE_PASSWORD("更改柜机本地登录凭据", "/device/update/pwd", false, "{\"username\":\"\",\"password\":\"\"}"),
    ADD_HOURS("增加柜机可用时间", "/cabinet/timelimitd/insert", false,
        "{\"weekStr\":\"星期一\",\"startTime\":\"09:00\",\"endTime\":\"21:00\",\"isOpen\":\"0\"}"),
    DELETE_HOURS("删除柜机可用时间", "/cabinet/timelimitd/delete", false, "{\"id\":\"\"}"),
    BOX_COUNT("设置箱格数量", "/box/update/count", false, "{\"boxCount\":1}"),
    BOX_NAMES("修改箱格名称及类型", "/box/update/name", false, "[{\"lockId\":1,\"boxName\":\"\",\"type\":0}]"),
    ADD_USERS("添加柜机本地用户", "/user/insert/batch", false,
        "[{\"userId\":\"\",\"userName\":\"\",\"nickName\":\"\",\"password\":\"\"}]"),
    DELETE_USERS("删除柜机本地用户", "/user/delete/batch", false, "{\"userIds\":[\"\"]}"),
    USER_FACE("上传柜机用户头像", "/user/upload/face", false, "{\"userId\":\"\"}"),
    BIND_BOXES("绑定柜机用户箱格", "/user/bind/box", false, "[{\"userId\":\"\",\"boxList\":[1]}]"),
    UNBIND_BOXES("解除柜机用户箱格绑定", "/user/unbind/box", false, "{\"userId\":\"\"}");

    final String label;
    final String path;
    final boolean read;
    final String example;
    final boolean lockSelection;

    LockerDeviceAction(String label, String path) {
        this.label = label;
        this.path = path;
        this.read = false;
        this.example = "";
        this.lockSelection = true;
    }

    LockerDeviceAction(String label, String path, boolean read, String example) {
        this.label = label;
        this.path = path;
        this.read = read;
        this.example = example;
        this.lockSelection = false;
    }

    boolean sensitive() {
        return this == DEVICE_PASSWORD || this == ADD_USERS || this == USER_FACE;
    }

    record Parameters(JsonNode payload, List<Integer> locks) {}

    Parameters parse(JsonNode payload, List<Integer> requestedLocks) {
        var locks = new TreeSet<Integer>();
        if (lockSelection) {
            if (requestedLocks == null || requestedLocks.isEmpty() || requestedLocks.size() > 40) invalid();
            requestedLocks.forEach(lock -> {
                if (lock == null || lock < 1 || lock > 999999999 || !locks.add(lock)) invalid();
            });
            var body = JsonNodeFactory.instance.objectNode();
            var list = body.put("type", 0).put("startLock", locks.first()).put("endLock", locks.last())
                .putArray("boxList");
            locks.forEach(list::add);
            return new Parameters(body, List.copyOf(locks));
        }

        JsonNode body = payload == null || payload.isNull() ? JsonNodeFactory.instance.objectNode() : payload;
        switch (this) {
            case CABINET_INFO, HOURS, DEVICE_USERS, REBOOT -> object(body, "");
            case USER_BOXES, UNBIND_BOXES, USER_FACE -> {
                object(body, "userId");
                text(body, "userId");
            }
            case CABINET_PROFILE -> {
                object(body, "systemName cabinetName companyName companyPhone");
                for (String field : List.of("systemName","cabinetName","companyName","companyPhone")) text(body,field);
            }
            case CABINET_STATE -> {
                object(body, "state");
                mode(body,"state");
            }
            case SET_TIME -> {
                object(body, "date");
                var value = body.path("date");
                if (!value.isIntegralNumber() || !value.canConvertToLong() || value.longValue() <= 0) invalid();
            }
            case DEVICE_PASSWORD -> {
                object(body, "username password");
                text(body, "username");
                text(body, "password");
            }
            case ADD_HOURS -> {
                object(body, "weekStr startTime endTime isOpen");
                text(body,"weekStr");
                if (!text(body,"startTime").matches("([01][0-9]|2[0-3]):[0-5][0-9]")
                    || !text(body,"endTime").matches("([01][0-9]|2[0-3]):[0-5][0-9]")) invalid();
                mode(body,"isOpen");
            }
            case DELETE_HOURS -> {
                object(body, "id");
                text(body, "id");
            }
            case BOX_COUNT -> {
                object(body, "boxCount");
                positive(body.path("boxCount"),200);
            }
            case BOX_NAMES -> {
                for (JsonNode row : array(body)) {
                    object(row,"lockId boxName type");
                    if (!locks.add(positive(row.path("lockId"),999999999))) invalid();
                    text(row,"boxName");
                    if (row.has("type") && (!row.path("type").isIntegralNumber() || !row.path("type").canConvertToInt())) invalid();
                }
            }
            case ADD_USERS -> {
                for (JsonNode row : array(body)) {
                    object(row,"userId userName nickName password staffCode sex roleName bindBox");
                    for (String field : List.of("userId","userName","nickName","password")) text(row,field);
                    for (String field : List.of("staffCode","sex","roleName")) if (row.has(field)) text(row,field);
                    if (row.has("bindBox")) for (JsonNode lock : array(row.path("bindBox"))) locks.add(positive(lock,999999999));
                }
            }
            case DELETE_USERS -> {
                object(body, "userIds");
                var ids = new HashSet<String>();
                for (JsonNode user : array(body.path("userIds"))) {
                    if (!user.isTextual() || user.asText().isBlank() || user.asText().length() > 120 || !ids.add(user.asText())) invalid();
                }
            }
            case BIND_BOXES -> {
                for (JsonNode row : array(body)) {
                    object(row, "userId boxList");
                    text(row, "userId");
                    for (JsonNode lock : array(row.path("boxList"))) if (!locks.add(positive(lock,999999999))) invalid();
                }
            }
            default -> invalid();
        }
        if (locks.size() > 40) invalid();
        return new Parameters(body,List.copyOf(locks));
    }

    private static void object(JsonNode value, String keys) {
        if (!value.isObject()) invalid();
        Set<String> allowed = keys.isEmpty() ? Set.of() : Set.of(keys.split(" "));
        value.fieldNames().forEachRemaining(key -> {
            if (!allowed.contains(key)) invalid();
        });
    }

    private static JsonNode array(JsonNode value) {
        if (!value.isArray() || value.isEmpty() || value.size() > 40) invalid();
        return value;
    }

    private static String text(JsonNode body, String key) {
        var value = body.path(key);
        if (!value.isTextual() || value.asText().isBlank() || value.asText().length() > 120) invalid();
        return value.asText();
    }

    private static void mode(JsonNode body, String key) {
        var value = body.path(key);
        if ((!value.isTextual() && !value.isIntegralNumber()) || !Set.of("0","1").contains(value.asText())) invalid();
    }

    private static int positive(JsonNode value, int max) {
        if (!value.isIntegralNumber() || !value.canConvertToInt() || value.intValue() < 1 || value.intValue() > max) invalid();
        return value.intValue();
    }

    private static void invalid() {
        throw badRequest("请核对厂家接口要求的设备操作参数");
    }
}
