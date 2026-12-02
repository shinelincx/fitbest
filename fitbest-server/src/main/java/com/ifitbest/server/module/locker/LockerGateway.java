package com.ifitbest.server.module.locker;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;

interface LockerGateway {
    boolean configured();

    JsonNode request(String device, UUID requestId, String method, String path,
                     Map<String, Object> body, Instant expiresAt);
}
