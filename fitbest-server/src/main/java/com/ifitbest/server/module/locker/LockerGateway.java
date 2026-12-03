package com.ifitbest.server.module.locker;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;

interface LockerGateway {
    boolean configured();
    default boolean vendorProtocol() { return false; }
    default boolean deviceWritesEnabled() { return !vendorProtocol(); }
    default boolean skipsLockTelemetry(String device) { return false; }

    JsonNode request(String device, UUID requestId, String method, String path,
                     Map<String, Object> body, Instant expiresAt);

    default JsonNode requestPayload(String device, UUID requestId, String method, String path,
                                    JsonNode payload, Instant expiresAt) {
        return null;
    }
}
