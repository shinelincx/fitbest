package com.ifitbest.server.module.notification;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.infra.persistence.Notification;
import com.ifitbest.server.infra.persistence.NotificationRepo;

/** 站内通知 —— 列表（含未读数）/ 标记已读 */
@Service
public class NotificationsService {

    private final NotificationRepo notifications;

    public NotificationsService(NotificationRepo notifications) {
        this.notifications = notifications;
    }

    public Map<String, Object> list(UUID userId, int limit, Integer page) {
        int size = Math.min(Math.max(limit, 1), 50);
        int pageNumber = page == null ? 1 : Math.max(page, 1);
        if ((pageNumber - 1L) * size > Integer.MAX_VALUE) throw BizException.badRequest("页码超出范围");
        var items = notifications.findByUserIdOrderByCreatedAtDescIdDesc(userId, PageRequest.of(pageNumber - 1, size));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items.stream().map(NotificationsService::serialize).toList());
        out.put("unreadCount", unreadCount(userId));
        if (page != null) out.put("hasMore", items.hasNext());
        return out;
    }

    public long unreadCount(UUID userId) {
        return notifications.countByUserIdAndReadAtIsNull(userId);
    }

    public Map<String, Object> detail(UUID userId, UUID id) {
        return serialize(notifications.findByIdAndUserId(id, userId)
            .orElseThrow(() -> BizException.notFound("通知不存在")));
    }

    public static Map<String, Object> serialize(Notification n) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", n.getId().toString());
        out.put("userId", n.getUserId().toString());
        out.put("type", n.getType());
        out.put("title", n.getTitle());
        out.put("body", n.getBody());
        out.put("link", n.getLink());
        out.put("readAt", n.getReadAt());
        out.put("createdAt", n.getCreatedAt());
        return out;
    }

    @Transactional
    public Map<String, Object> markRead(UUID userId, UUID id) {
        if (notifications.markRead(userId, id, Times.nowUtc()) == 0 && !notifications.existsByIdAndUserId(id, userId)) {
            throw BizException.notFound("通知不存在");
        }
        return Map.of("ok", true);
    }

    @Transactional
    public Map<String, Object> markAllRead(UUID userId) {
        notifications.markAllRead(userId, Times.nowUtc());
        return Map.of("ok", true);
    }
}
