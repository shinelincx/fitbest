package com.ifitbest.server.module.notification;

import java.util.Map;
import java.util.UUID;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.CurrentUser;

/** 通知端点 —— /api/v1/me/notifications */
@RestController
@RequestMapping("/api/v1/me/notifications")
@Authed
public class NotificationsController {

    private final NotificationsService notifications;

    public NotificationsController(NotificationsService notifications) {
        this.notifications = notifications;
    }

    @GetMapping
    public ResponseEntity<Map<String, Object>> list(@CurrentUser UUID userId,
        @RequestParam(defaultValue = "20") int limit, @RequestParam(required = false) Integer page) {
        return privateResponse(notifications.list(userId, limit, page));
    }

    @GetMapping("unread-count")
    public ResponseEntity<Map<String, Object>> unreadCount(@CurrentUser UUID userId) {
        return privateResponse(Map.of("unreadCount", notifications.unreadCount(userId)));
    }

    @GetMapping("{id}")
    public ResponseEntity<Map<String, Object>> detail(@CurrentUser UUID userId, @PathVariable UUID id) {
        return privateResponse(notifications.detail(userId, id));
    }

    @PostMapping("{id}/read")
    public Map<String, Object> markRead(@CurrentUser UUID userId, @PathVariable UUID id) {
        return notifications.markRead(userId, id);
    }

    @PostMapping("read-all")
    public Map<String, Object> markAllRead(@CurrentUser UUID userId) {
        return notifications.markAllRead(userId);
    }

    private static ResponseEntity<Map<String, Object>> privateResponse(Map<String, Object> body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }
}
