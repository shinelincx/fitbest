package com.ifitbest.server.module.locker;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.eclipse.paho.mqttv5.client.IMqttMessageListener;
import org.eclipse.paho.mqttv5.client.MqttAsyncClient;
import org.eclipse.paho.mqttv5.client.MqttConnectionOptions;
import org.eclipse.paho.mqttv5.client.persist.MemoryPersistence;
import org.eclipse.paho.mqttv5.common.MqttMessage;
import org.eclipse.paho.mqttv5.common.MqttSubscription;
import org.eclipse.paho.mqttv5.common.packet.MqttProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

class LockerMqttTest {
    @Test
    @EnabledIfEnvironmentVariable(named="FITBEST_LOCKER_TEST_MQTT_URI", matches=".+")
    void vendorInquiryCorrelatesAResponseWithoutDeviceIdAndBlocksWritesByDefault() throws Exception {
        String broker=System.getenv("FITBEST_LOCKER_TEST_MQTT_URI");
        var json=new ObjectMapper();
        String device="vendor-" + UUID.randomUUID();
        var gateway=new LockerMqtt(json,broker,"","","","","",true,"vendor",false,true,"");
        var worker=new MqttAsyncClient(broker,"fake-" + device,new MemoryPersistence());
        var observed=new AtomicReference<JsonNode>();
        try {
            worker.connect(new MqttConnectionOptions()).waitForCompletion(3000);
            IMqttMessageListener receiver = (topic,message) -> {
                var packet=json.readTree(message.getPayload());
                observed.set(packet);
                String reply=packet.path("backTopic").asText();
                var response=json.createObjectNode().put("uuid",UUID.randomUUID().toString()).put("code",500);
                worker.publish(reply,new MqttMessage(json.writeValueAsBytes(response)));
                response.put("uuid",packet.path("uuid").asText()).put("code",0);
                worker.publish(reply,new MqttMessage(json.writeValueAsBytes(response)));
            };
            worker.subscribe(new MqttSubscription[]{new MqttSubscription("/device/forward/" + device,0)},
                null,null,new IMqttMessageListener[]{receiver},new MqttProperties()).waitForCompletion(3000);

            UUID id=UUID.randomUUID();
            var result=gateway.request(device,id,"GET","/record/list",Map.of("pageNO","2"),Instant.now().plusSeconds(5));
            assertThat(result).isNotNull();
            assertThat(result.path("code").asInt()).isZero();
            assertThat(observed.get().path("method").asText()).isEqualTo("get");
            assertThat(observed.get().path("url").asText()).isEqualTo("/record/list?pageNO=2");
            assertThat(observed.get().path("data").asText()).isEqualTo("{}");
            assertThat(observed.get().path("backTopic").asText()).isEqualTo("fitbest/lockers/reply/pilot/" + device);
            assertThat(observed.get().has("requestId")).isFalse();
            assertThat(gateway.request(device,UUID.randomUUID(),"POST","/box/open",Map.of(),Instant.now().plusSeconds(2))).isNull();
            assertThat(observed.get().path("uuid").asText()).isEqualTo(id.toString());
        } finally {
            gateway.close();
            if (worker.isConnected()) worker.disconnect().waitForCompletion(3000);
            worker.close(true);
        }
    }

    @Test
    @EnabledIfEnvironmentVariable(named="FITBEST_LOCKER_TEST_MQTT_URI", matches=".+")
    void emqxRoundTripUsesConfiguredTopicsSingleBoxAndCorrelatedEvidence() throws Exception {
        String broker=System.getenv("FITBEST_LOCKER_TEST_MQTT_URI");
        var json=new ObjectMapper();
        String device="cabinet-"+UUID.randomUUID();
        var gateway=new LockerMqtt(json,broker,"","","","test/locker/{device}/request","test/reply/{instance}/{device}",true);
        var worker=new MqttAsyncClient(broker,"fake-"+device,new MemoryPersistence());
        var observed=new AtomicReference<JsonNode>();
        try {
            worker.connect(new MqttConnectionOptions()).waitForCompletion(3000);
            IMqttMessageListener listener = (topic,message) -> {
                if (message.isRetained() || message.getProperties().getMessageExpiryInterval()==null) return;
                var packet=json.readTree(message.getPayload());
                if (!Instant.now().isBefore(Instant.parse(packet.path("expiresAt").asText()))) return;
                observed.set(packet);
                var reply=json.createObjectNode().put("requestId",packet.path("requestId").asText())
                    .put("deviceId","another-device").put("code",0).put("doorOpened",false);
                String topicOut=packet.path("replyTopic").asText();
                worker.publish(topicOut,new MqttMessage(json.writeValueAsBytes(reply)));
                reply.put("deviceId",device).put("doorOpened",true);
                worker.publish(topicOut,new MqttMessage(json.writeValueAsBytes(reply)));
            };
            var filters=new MqttSubscription[]{new MqttSubscription("test/locker/"+device+"/request",0)};
            worker.subscribe(filters,null,null,new IMqttMessageListener[]{listener},new MqttProperties())
                .waitForCompletion(3000);

            var result=gateway.request(device,UUID.randomUUID(),"POST","/box/open",
                Map.of("type",0,"boxList",java.util.List.of(7),"startLock",7,"endLock",7),Instant.now().plusSeconds(5));
            assertThat(result).isNotNull();
            assertThat(result.path("doorOpened").asBoolean()).isTrue();
            assertThat(observed.get().path("path").asText()).isEqualTo("/box/open");
            assertThat(observed.get().path("body").path("boxList").size()).isEqualTo(1);
            assertThat(observed.get().path("body").path("boxList").get(0).asInt()).isEqualTo(7);
            assertThat(gateway.request(device,UUID.randomUUID(),"POST","/box/open",Map.of(),Instant.now().minusSeconds(1)))
                .isNull();
        } finally {
            gateway.close();
            if (worker.isConnected()) worker.disconnect().waitForCompletion(3000);
            worker.close(true);
        }
    }
}
