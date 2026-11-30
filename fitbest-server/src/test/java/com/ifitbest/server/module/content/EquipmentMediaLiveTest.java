package com.ifitbest.server.module.content;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.imageio.ImageIO;

import com.aliyun.oss.ClientBuilderConfiguration;
import com.aliyun.oss.OSSClientBuilder;
import com.aliyun.oss.common.auth.DefaultCredentialProvider;
import com.aliyun.oss.common.comm.SignVersion;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mockito.ArgumentMatchers;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

@EnabledIfEnvironmentVariable(named = "FITBEST_OSS_LIVE_TEST", matches = "1")
class EquipmentMediaLiveTest {
    private static final String ORIGIN = "https://cloud.thinkfiter.com";
    private final HttpClient browser = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();

    @Test
    void browserSignedUploadAndPreview() throws Exception {
        var image = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "PNG", image));
        roundTrip("image/png", image.toByteArray());
        try (var sample = getClass().getResourceAsStream("/equipment-media-probe.mp4")) {
            assertNotNull(sample, "MP4 probe fixture");
            roundTrip("video/mp4", sample.readAllBytes());
        }
    }

    private void roundTrip(String type, byte[] data) {
        var db = mock(JdbcTemplate.class);
        var ready = new AtomicBoolean();
        when(db.query(anyString(), ArgumentMatchers.<RowMapper<EquipmentMedia.Stored>>any(), any(UUID.class)))
            .thenAnswer(call -> List.of(new EquipmentMedia.Stored(type, data.length, ready.get())));
        when(db.update(contains("SET ready = true"), any(UUID.class))).thenAnswer(call -> {
            ready.set(true);
            return 1;
        });

        String bucket = setting("BUCKET"), region = setting("REGION"), address = setting("ENDPOINT");
        String accessKey = setting("ACCESS_KEY_ID"), secret = setting("ACCESS_KEY_SECRET");
        boolean cname = Boolean.parseBoolean(setting("CNAME"));
        var media = new EquipmentMedia(db, bucket, region, address, accessKey, secret, cname);
        UUID uploaded = null;
        String stage = "signing";
        try {
            assertTrue(media.configured());
            var intent = media.start(type, data.length);
            URI signedUpload = URI.create(intent.url());
            stage = "browser CORS";
            var preflight = send(request(signedUpload)
                .header("Origin", ORIGIN).header("Access-Control-Request-Method", "PUT")
                .header("Access-Control-Request-Headers", "content-type,x-oss-forbid-overwrite")
                .method("OPTIONS", HttpRequest.BodyPublishers.noBody()));
            assertEquals(200, preflight.statusCode(), stage);
            assertEquals(ORIGIN, preflight.headers().firstValue("Access-Control-Allow-Origin").orElse(""), stage);

            stage = "signed PUT";
            var request = request(signedUpload).header("Origin", ORIGIN);
            intent.headers().forEach(request::header);
            uploaded = intent.id();
            var result = send(request.PUT(HttpRequest.BodyPublishers.ofByteArray(data)));
            assertEquals(200, result.statusCode(), stage);
            assertEquals(ORIGIN, result.headers().firstValue("Access-Control-Allow-Origin").orElse(""), stage);

            stage = "HeadObject completion";
            media.complete(uploaded);
            assertTrue(ready.get(), stage);

            stage = "signed preview range";
            var preview = send(request(media.playback(uploaded)).header("Range", "bytes=0-15").GET());
            assertEquals(206, preview.statusCode(), stage);
            assertEquals(type, preview.headers().firstValue("Content-Type").orElse(""), stage);
            assertArrayEquals(Arrays.copyOf(data, 16), preview.body(), stage);
        } catch (Exception failure) {
            throw new AssertionError(type + " OSS probe failed at " + stage + " (" + failure.getClass().getSimpleName() + ")");
        } finally {
            media.close();
            if (uploaded != null) {
                var config = new ClientBuilderConfiguration();
                config.setSignatureVersion(SignVersion.V4);
                config.setSupportCname(cname);
                var cleanup = OSSClientBuilder.create().endpoint(address).region(region).clientConfiguration(config)
                    .credentialsProvider(new DefaultCredentialProvider(accessKey, secret)).build();
                try {
                    cleanup.deleteObject(bucket, "equipment-content/" + uploaded);
                } catch (Exception failure) {
                    throw new AssertionError("OSS probe object could not be removed (" + failure.getClass().getSimpleName() + ")");
                } finally {
                    cleanup.shutdown();
                }
            }
        }
        System.out.println(type + " OSS upload, object validation and partial preview passed. Probe object removed.");
    }

    private static HttpRequest.Builder request(URI uri) {
        return HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(45));
    }

    private HttpResponse<byte[]> send(HttpRequest.Builder request) throws Exception {
        return browser.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    private static String setting(String name) {
        return System.getenv("FITBEST_OSS_" + name);
    }
}
