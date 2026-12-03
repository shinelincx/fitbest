package com.ifitbest.server.module.locker;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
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
import org.springframework.beans.factory.annotation.Autowired;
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
    private final boolean vendor;
    private final boolean allowVendorWrites;
    private final boolean vendorGetQuery;
    private final Set<String> noLockStateDevices;
    private final Set<String> vendorSubscriptions = new HashSet<>();
    private final String instance = UUID.randomUUID().toString();
    private final Map<UUID, Reply> replies = new ConcurrentHashMap<>();
    private MqttAsyncClient client;

    @Autowired
    LockerMqtt(ObjectMapper json,
               @Value("${FITBEST_LOCKER_MQTT_URI:}") String uri,
               @Value("${FITBEST_LOCKER_MQTT_USERNAME:}") String username,
               @Value("${FITBEST_LOCKER_MQTT_PASSWORD:}") String password,
               @Value("${FITBEST_LOCKER_MQTT_CA_BASE64:}") String caBase64,
               @Value("${FITBEST_LOCKER_MQTT_REQUEST_TOPIC:}") String requestTopic,
               @Value("${FITBEST_LOCKER_MQTT_REPLY_TOPIC:}") String replyTopic,
               @Value("${FITBEST_LOCKER_MQTT_ALLOW_LOCAL_PLAINTEXT:false}") boolean allowLocalPlaintext,
               @Value("${FITBEST_LOCKER_MQTT_PROTOCOL:fitbest}") String protocol,
               @Value("${FITBEST_LOCKER_MQTT_ALLOW_VENDOR_WRITES:false}") boolean allowVendorWrites,
               @Value("${FITBEST_LOCKER_MQTT_VENDOR_GET_QUERY:true}") boolean vendorGetQuery,
               @Value("${FITBEST_LOCKER_MQTT_NO_LOCK_STATE_DEVICES:}") String noLockStateDevices) {
        this.json = json;
        this.uri = uri;
        this.username = username;
        this.password = password;
        this.brokerTrust = caBase64.isBlank() ? null : trust(caBase64);
        if (!Set.of("fitbest", "vendor").contains(protocol)) throw new IllegalArgumentException("Invalid locker MQTT protocol");
        this.vendor = "vendor".equals(protocol);
        this.allowVendorWrites = allowVendorWrites;
        this.vendorGetQuery = vendorGetQuery;
        this.noLockStateDevices = Arrays.stream(noLockStateDevices.split(",")).map(String::strip)
            .filter(device -> !device.isEmpty()).collect(Collectors.toUnmodifiableSet());
        if (this.noLockStateDevices.stream().anyMatch(device -> !device.matches("[A-Za-z0-9_-]{1,80}"))) {
            throw new IllegalArgumentException("Invalid locker device without lock telemetry");
        }
        this.requestTopic = requestTopic.isBlank() ? (vendor ? "/device/forward/{device}" : "fitbest/lockers/{device}/request") : requestTopic;
        String replyPattern = replyTopic.isBlank()
            ? (vendor ? "fitbest/lockers/reply/pilot/{device}" : "fitbest/lockers/reply/{instance}/{device}")
            : replyTopic;
        this.replyTopic = replyPattern.replace("{instance}", instance);
        if (!uri.isBlank()) {
            URI broker = URI.create(uri);
            boolean local = "localhost".equals(broker.getHost()) || "127.0.0.1".equals(broker.getHost());
            if (!"ssl".equals(broker.getScheme()) && !(allowLocalPlaintext && local && "tcp".equals(broker.getScheme()))) {
                throw new IllegalArgumentException("Locker MQTT requires ssl:// (local test may use tcp://)");
            }
            if (!Arrays.asList(this.requestTopic.split("/")).contains("{device}")
                    || !Arrays.asList(replyPattern.split("/")).contains("{device}")
                    || !vendor && !Arrays.asList(replyPattern.split("/")).contains("{instance}")
                    || this.requestTopic.matches(".*[+#].*") || replyPattern.matches(".*[+#].*")
                    || this.replyTopic.indexOf("{device}") != this.replyTopic.lastIndexOf("{device}")) {
                throw new IllegalArgumentException("Invalid locker MQTT topic templates");
            }
        }
    }

    LockerMqtt(ObjectMapper json, String uri, String username, String password, String caBase64,
               String requestTopic, String replyTopic, boolean allowLocalPlaintext) {
        this(json, uri, username, password, caBase64, requestTopic, replyTopic, allowLocalPlaintext, "fitbest", false, false, "");
    }

    @Override
    public boolean skipsLockTelemetry(String device) {
        return vendor && noLockStateDevices.contains(device);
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
    public boolean vendorProtocol() {
        return vendor;
    }

    @Override
    public boolean deviceWritesEnabled() {
        return !vendor || allowVendorWrites;
    }

    @Override
    public JsonNode request(String device, UUID requestId, String method, String path,
                            Map<String, Object> body, Instant expiresAt) {
        return requestPayload(device,requestId,method,path,json.valueToTree(body),expiresAt);
    }

    @Override
    public JsonNode requestPayload(String device, UUID requestId, String method, String path,
                                   JsonNode body, Instant expiresAt) {
        if (!configured() || (!"GET".equals(method) && !deviceWritesEnabled())) return null;
        Reply reply = new Reply(device, new CompletableFuture<>());
        if (replies.putIfAbsent(requestId, reply) != null) return null;
        try {
            MqttAsyncClient connected = connection(device, expiresAt);
            long remaining = remaining(expiresAt);
            String responseTopic = replyTopic.replace("{device}", device);
            Map<String, Object> payload = vendor
                ? vendorMessage(requestId, method, path, body, responseTopic)
                : Map.of("requestId", requestId, "deviceId", device, "method", method, "path", path,
                    "body", body, "replyTopic", responseTopic, "expiresAt", expiresAt.toString());
            MqttMessage message = new MqttMessage(json.writeValueAsBytes(payload));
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

    private Map<String,Object> vendorMessage(UUID requestId, String method, String path, JsonNode body,
                                              String responseTopic) throws Exception {
        if (vendorGetQuery && "GET".equals(method) && body.isObject() && !body.isEmpty()) {
            var entries = new java.util.TreeMap<String,String>();
            body.fields().forEachRemaining(item -> entries.put(item.getKey(), item.getValue().asText()));
            path += "?" + entries.entrySet().stream().map(item ->
                URLEncoder.encode(item.getKey(), StandardCharsets.UTF_8) + "="
                    + URLEncoder.encode(item.getValue(), StandardCharsets.UTF_8)).collect(Collectors.joining("&"));
            body = json.createObjectNode();
        }
        return Map.of("uuid", requestId, "method", method.toLowerCase(Locale.ROOT), "url", path,
            "data", json.writeValueAsString(body), "backTopic", responseTopic);
    }

    private long remaining(Instant expiresAt) throws java.util.concurrent.TimeoutException {
        long millis = Duration.between(Instant.now(), expiresAt).toMillis();
        if (millis <= 0) throw new java.util.concurrent.TimeoutException();
        return millis;
    }

    private synchronized MqttAsyncClient connection(String device, Instant expiresAt) throws Exception {
        if (client != null && client.isConnected() && vendor && !vendorSubscriptions.contains(device)) {
            subscribe(client, replyTopic.replace("{device}", device), expiresAt);
            vendorSubscriptions.add(device);
        }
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
            subscribe(next, replyTopic.replace("{device}", vendor ? device : "+"), expiresAt);
            if (vendor) vendorSubscriptions.add(device);
            client = next;
            return client;
        } finally {
            if (client != next) dispose(next);
        }
    }

    private void subscribe(MqttAsyncClient connected, String filter, Instant expiresAt) throws Exception {
        var subscription = connected.subscribe(new MqttSubscription[]{new MqttSubscription(filter, 1)}, null, null,
            new IMqttMessageListener[]{this::receive}, new MqttProperties());
        subscription.waitForCompletion(Math.min(remaining(expiresAt), 3000));
        if (Arrays.stream(subscription.getReasonCodes()).anyMatch(code -> code >= 128)) {
            throw new IllegalStateException("Locker reply subscription rejected");
        }
    }

    private void receive(String topic, MqttMessage message) {
        if (message.isRetained() || message.getPayload().length > 1_000_000) return;
        try {
            JsonNode data = json.readTree(message.getPayload());
            Reply reply = replies.get(UUID.fromString(data.path(vendor ? "uuid" : "requestId").asText()));
            if (reply != null && (vendor || reply.device().equals(data.path("deviceId").asText()))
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
        vendorSubscriptions.clear();
    }
}
