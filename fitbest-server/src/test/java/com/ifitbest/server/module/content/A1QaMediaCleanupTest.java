package com.ifitbest.server.module.content;

import java.util.UUID;

import com.aliyun.oss.ClientBuilderConfiguration;
import com.aliyun.oss.OSSClientBuilder;
import com.aliyun.oss.common.auth.DefaultCredentialProvider;
import com.aliyun.oss.common.comm.SignVersion;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

@EnabledIfEnvironmentVariable(named = "FITBEST_A1_QA_OBJECT_IDS", matches = "[0-9a-f,-]+")
class A1QaMediaCleanupTest {
    @Test
    void deleteOnlyObjectsCreatedForAcceptance() {
        String bucket = setting("BUCKET");
        var config = new ClientBuilderConfiguration();
        config.setSignatureVersion(SignVersion.V4);
        config.setSupportCname(Boolean.parseBoolean(setting("CNAME")));
        var client = OSSClientBuilder.create().endpoint(setting("ENDPOINT")).region(setting("REGION"))
            .credentialsProvider(new DefaultCredentialProvider(setting("ACCESS_KEY_ID"), setting("ACCESS_KEY_SECRET")))
            .clientConfiguration(config).build();
        try {
            for (String id : System.getenv("FITBEST_A1_QA_OBJECT_IDS").split(",")) {
                String key = "equipment-content/" + UUID.fromString(id);
                client.deleteObject(bucket, key);
                if (client.doesObjectExist(bucket, key)) throw new IllegalStateException("Test object is still present");
            }
        } finally {
            client.shutdown();
        }
    }

    private static String setting(String key) {
        return System.getenv("FITBEST_OSS_" + key);
    }
}
