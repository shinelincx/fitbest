package com.ifitbest.server.module.locker;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManagerFactory;
import org.eclipse.paho.mqttv5.client.IMqttMessageListener;
import org.eclipse.paho.mqttv5.client.MqttAsyncClient;
import org.eclipse.paho.mqttv5.client.MqttConnectionOptions;
import org.eclipse.paho.mqttv5.client.persist.MemoryPersistence;
import org.eclipse.paho.mqttv5.common.MqttMessage;
import org.eclipse.paho.mqttv5.common.MqttSubscription;
import org.eclipse.paho.mqttv5.common.packet.MqttProperties;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
final class LockerMqtt implements LockerGateway {
    private final ObjectMapper json;
    private final String uri;
    private final String username;
    private final String password;
    private final SSLSocketFactory brokerTrust;
    private final String requestTopic;
    private final String replyTopic;
    private final String instance = UUID.randomUUID().toString();
    private final Map<UUID, Reply> replies = new ConcurrentHashMap<>();
    private MqttAsyncClient client;

    LockerMqtt(ObjectMapper json,
               @Value("${FITBEST_LOCKER_MQTT_URI:}") String uri,
               @Value("${FITBEST_LOCKER_MQTT_USERNAME:}") String username,
               @Value("${FITBEST_LOCKER_MQTT_PASSWORD:}") String password,
               @Value("${FITBEST_LOCKER_MQTT_CA_BASE64:}") String caBase64,
               @Value("${FITBEST_LOCKER_MQTT_REQUEST_TOPIC:}") String requestTopic,
               @Value("${FITBEST_LOCKER_MQTT_REPLY_TOPIC:}") String replyTopic,
               @Value("${FITBEST_LOCKER_MQTT_ALLOW_LOCAL_PLAINTEXT:false}") boolean allowLocalPlaintext) {
        this.json = json;
        this.uri = uri;
        this.username = username;
        this.password = password;
        this.brokerTrust = caBase64.isBlank() ? null : trust(caBase64);
        this.requestTopic = requestTopic.isBlank() ? "fitbest/lockers/{device}/request" : requestTopic;
        String replyPattern = replyTopic.isBlank() ? "fitbest/lockers/reply/{instance}/{device}" : replyTopic;
        this.replyTopic = replyPattern.replace("{instance}", instance);
        if (!uri.isBlank()) {
            URI broker = URI.create(uri);
            boolean local = "localhost".equals(broker.getHost()) || "127.0.0.1".equals(broker.getHost());
            if (!"ssl".equals(broker.getScheme()) && !(allowLocalPlaintext && local && "tcp".equals(broker.getScheme()))) {
                throw new IllegalArgumentException("Locker MQTT requires ssl:// (local test may use tcp://)");
            }
            if (!Arrays.asList(this.requestTopic.split("/")).contains("{device}")
                    || !Arrays.asList(replyPattern.split("/")).containsAll(java.util.List.of("{instance}", "{device}"))
                    || this.requestTopic.matches(".*[+#].*") || replyPattern.matches(".*[+#].*")
                    || this.replyTopic.indexOf("{device}") != this.replyTopic.lastIndexOf("{device}")) {
                throw new IllegalArgumentException("Invalid locker MQTT topic templates");
            }
        }
    }

    private static SSLSocketFactory trust(String encodedCa) {
        try {
            var bytes = new ByteArrayInputStream(Base64.getDecoder().decode(encodedCa));
            var cert = CertificateFactory.getInstance("X.509").generateCertificate(bytes);
            var store = KeyStore.getInstance(KeyStore.getDefaultType());
            store.load(null, null);
            store.setCertificateEntry("fitbest-locker-broker", cert);
            var managers = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            managers.init(store);
            var tls = SSLContext.getInstance("TLS");
            tls.init(null, managers.getTrustManagers(), null);
            return tls.getSocketFactory();
        } catch (Exception invalid) {
            throw new IllegalArgumentException("Invalid locker MQTT CA certificate", invalid);
        }
    }

    private record Reply(String device, CompletableFuture<JsonNode> result) {}

    @Override
    public boolean configured() {
        return !uri.isBlank();
    }

    @Override
    public JsonNode request(String device, UUID requestId, String method, String path,
                            Map<String, Object> body, Instant expiresAt) {
        if (!configured()) return null;
        Reply reply = new Reply(device, new CompletableFuture<>());
        if (replies.putIfAbsent(requestId, reply) != null) return null;
        try {
            MqttAsyncClient connected = connection(expiresAt);
            long remaining = remaining(expiresAt);
            MqttMessage message = new MqttMessage(json.writeValueAsBytes(Map.of(
                "requestId", requestId, "deviceId", device, "method", method, "path", path,
                "body", body, "replyTopic", replyTopic.replace("{device}", device), "expiresAt", expiresAt.toString())));
            message.setQos(0);
            MqttProperties properties = new MqttProperties();
            properties.setMessageExpiryInterval(Math.max(1L, (remaining + 999L) / 1000L));
            message.setProperties(properties);
            remaining(expiresAt);
            connected.publish(requestTopic.replace("{device}", device), message);
            return reply.result().get(remaining(expiresAt), TimeUnit.MILLISECONDS);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception unavailable) {
            return null;
        } finally {
            replies.remove(requestId, reply);
        }
    }

    private long remaining(Instant expiresAt) throws java.util.concurrent.TimeoutException {
        long millis = Duration.between(Instant.now(), expiresAt).toMillis();
        if (millis <= 0) throw new java.util.concurrent.TimeoutException();
        return millis;
    }

    private synchronized MqttAsyncClient connection(Instant expiresAt) throws Exception {
        if (client != null && client.isConnected()) return client;
        close();
        MqttAsyncClient next = new MqttAsyncClient(uri, "fitbest-locker-" + instance, new MemoryPersistence());
        try {
            MqttConnectionOptions options = new MqttConnectionOptions();
            options.setCleanStart(true);
            options.setHttpsHostnameVerificationEnabled(true);
            if (brokerTrust != null) options.setSocketFactory(brokerTrust);
            options.setSessionExpiryInterval(0L);
            options.setConnectionTimeout(3);
            if (!username.isBlank()) options.setUserName(username);
            if (!password.isEmpty()) options.setPassword(password.getBytes(StandardCharsets.UTF_8));
            next.connect(options).waitForCompletion(Math.min(remaining(expiresAt), 3000));
            var filters = new MqttSubscription[]{new MqttSubscription(replyTopic.replace("{device}", "+"), 1)};
            var subscription = next.subscribe(filters, null, null,
                new IMqttMessageListener[]{this::receive}, new MqttProperties());
            subscription.waitForCompletion(Math.min(remaining(expiresAt), 3000));
            if (Arrays.stream(subscription.getReasonCodes()).anyMatch(code -> code >= 128)) {
                throw new IllegalStateException("Locker reply subscription rejected");
            }
            client = next;
            return client;
        } finally {
            if (client != next) dispose(next);
        }
    }

    private void receive(String topic, MqttMessage message) {
        if (message.isRetained() || message.getPayload().length > 1_000_000) return;
        try {
            JsonNode data = json.readTree(message.getPayload());
            Reply reply = replies.get(UUID.fromString(data.path("requestId").asText()));
            if (reply != null && reply.device().equals(data.path("deviceId").asText())
                    && topic.equals(replyTopic.replace("{device}", reply.device()))) reply.result().complete(data);
        } catch (Exception invalidReply) {
            // A malformed or unaffiliated message cannot complete a request.
        }
    }

    private void dispose(MqttAsyncClient current) {
        try {
            if (current.isConnected()) current.disconnectForcibly(0, 200, false);
        } catch (Exception ignored) {
            // Closing below also clears resources when the connection is already broken.
        }
        try {
            current.close(true);
        } catch (Exception ignored) {
            // The next request will create a new clean session.
        }
    }

    @PreDestroy
    synchronized void close() {
        if (client != null) dispose(client);
        client = null;
    }
}
