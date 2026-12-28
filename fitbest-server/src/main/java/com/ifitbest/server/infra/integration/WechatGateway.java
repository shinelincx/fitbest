package com.ifitbest.server.infra.integration;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

import org.springframework.stereotype.Service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.common.util.Times;
import com.ifitbest.server.config.FitbestProperties;

/** 微信小程序使用 code2Session，移动应用和网站使用 OAuth。 */
@Service
public class WechatGateway {

    public record WechatIdentity(String openid, String unionid, String nickname) {
    }

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final FitbestProperties props;

    public WechatGateway(FitbestProperties props) {
        this.props = props;
    }

    public WechatIdentity exchange(String code, String client) {
        var config = props.getWechat();
        boolean mini = "miniprogram".equals(client) || "miniapp".equals(client) || "mini".equals(client);
        String appId = config.getAppId();
        String secret = config.getAppSecret();
        if ("web".equals(client)) {
            appId = config.getWebAppId();
            secret = config.getWebAppSecret();
        } else if (mini && (!config.getMiniAppId().isBlank() || !config.getMiniAppSecret().isBlank())) {
            // Never combine credentials belonging to different applications.
            appId = config.getMiniAppId();
            secret = config.getMiniAppSecret();
        }

        if (appId == null || appId.isBlank() || secret == null || secret.isBlank()) {
            if (props.isProd() || mini) {
                throw new BizException(503, "微信登录未配置，请联系管理员");
            }
            String devId = Times.sha256Hex(code).substring(0, 20);
            return new WechatIdentity("dev_" + devId, "devu_" + devId, null);
        }

        try {
            String endpoint = mini ? "jscode2session" : "oauth2/access_token";
            URI url = URI.create("https://api.weixin.qq.com/sns/" + endpoint + "?appid=" + encode(appId)
                + "&secret=" + encode(secret) + (mini ? "&js_code=" : "&code=") + encode(code)
                + "&grant_type=authorization_code");
            JsonNode data = fetch(url);
            int error = data.path("errcode").asInt();
            if (error != 0 || data.path("openid").asText("").isBlank()) {
                throw switch (error) {
                    case 40013, 40125 -> new BizException(503, "微信登录配置无效，请联系管理员");
                    case 40029, 40163 -> BizException.badRequest("微信授权码无效或已使用，请重新授权");
                    case 45011 -> new BizException(429, "微信登录过于频繁，请稍后重试");
                    default -> new BizException(502, "微信授权失败，请稍后重试");
                };
            }

            String nickname = null;
            if (!mini && data.hasNonNull("access_token")) {
                try {
                    URI infoUrl = URI.create("https://api.weixin.qq.com/sns/userinfo?access_token="
                        + encode(data.get("access_token").asText()) + "&openid=" + encode(data.get("openid").asText()));
                    nickname = fetch(infoUrl).path("nickname").asText(null);
                } catch (InterruptedException interrupted) {
                    throw interrupted;
                } catch (Exception ignored) {
                    // 拉取昵称失败不阻断登录
                }
            }

            String unionid = data.path("unionid").asText("");
            return new WechatIdentity(data.get("openid").asText(), unionid.isBlank() ? null : unionid, nickname);
        } catch (BizException e) {
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BizException(503, "微信授权中断，请重试");
        } catch (Exception e) {
            // HTTP exceptions can include URLs containing secrets and authorization codes.
            throw new BizException(502, "微信授权失败，请稍后重试");
        }
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private JsonNode fetch(URI uri) throws java.io.IOException, InterruptedException {
        var response = http.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(10)).GET().build(),
            HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new BizException(502, "微信服务暂不可用，请稍后重试");
        }
        return MAPPER.readTree(response.body());
    }
}
