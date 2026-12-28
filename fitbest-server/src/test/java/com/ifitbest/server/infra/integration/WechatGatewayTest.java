package com.ifitbest.server.infra.integration;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;

import com.ifitbest.server.module.auth.AuthController;
import com.ifitbest.server.module.auth.AuthService;

import com.ifitbest.server.common.error.BizException;
import com.ifitbest.server.config.FitbestProperties;

class WechatGatewayTest {
    private final FitbestProperties props = new FitbestProperties();
    private final HttpClient http = mock(HttpClient.class);
    private final WechatGateway gateway = new WechatGateway(props);

    WechatGatewayTest() {
        props.setEnv("production");
        props.getWechat().setAppId("mobile");
        props.getWechat().setAppSecret("secret");
        props.getWechat().setWebAppId("website");
        props.getWechat().setWebAppSecret("websecret");
        ReflectionTestUtils.setField(gateway, "http", http);
    }

    @SuppressWarnings("unchecked")
    private void respond(String json) throws Exception {
        HttpResponse<String> response = mock(HttpResponse.class);
        when(response.body()).thenReturn(json);
        when(response.statusCode()).thenReturn(200);
        doReturn(response).when(http).send(any(), any());
    }

    @Test void miniProgramUsesSessionApiAndExposesOnlyIdentity() throws Exception {
        respond("""
            {"openid":"user","unionid":"shared","session_key":"private","errcode":0}
            """);
        var result = gateway.exchange("a+b&x", "miniprogram");
        assertEquals(new WechatGateway.WechatIdentity("user", "shared", null), result);
        var request = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http).send(request.capture(), any());
        var uri = request.getValue().uri();
        assertEquals("/sns/jscode2session", uri.getPath());
        assertTrue(uri.getRawQuery().contains("js_code=a%2Bb%26x"));
    }

    @Test void configurationErrorIsSanitized() throws Exception {
        respond("""
            {"errcode":40125,"errmsg":"invalid appsecret private"}
            """);
        var error = assertThrows(BizException.class, () -> gateway.exchange("test", "miniprogram"));
        assertEquals(503, error.getCode());
        assertFalse(error.getMessage().contains("private"));
    }

    @Test void expiredCodeCanBeRetried() throws Exception {
        respond("""
            {"errcode":40029}
            """);
        assertEquals(400, assertThrows(BizException.class, () -> gateway.exchange("test", "miniprogram")).getCode());
    }

    @Test void appAndWebKeepOAuth() throws Exception {
        respond("""
            {"openid":"user"}
            """);
        for (String client : new String[]{"app", "web"}) {
            gateway.exchange("code", client);
            var request = ArgumentCaptor.forClass(HttpRequest.class);
            verify(http).send(request.capture(), any());
            var uri = request.getValue().uri();
            assertEquals("/sns/oauth2/access_token", uri.getPath());
            assertTrue(uri.getQuery().contains("appid=" + ("app".equals(client) ? "mobile" : "website")));
            clearInvocations(http);
        }
    }

    @Test void separateMiniCredentialsMustBeComplete() throws Exception {
        props.getWechat().setMiniAppId("mini-id");
        assertEquals(503, assertThrows(BizException.class, () -> gateway.exchange("test", "mini")).getCode());
        verifyNoInteractions(http);
        props.getWechat().setMiniAppSecret("mini-secret");
        respond("""
            {"openid":"user"}
            """);
        gateway.exchange("test", "miniapp");
        var request = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http).send(request.capture(), any());
        assertTrue(request.getValue().uri().getQuery().startsWith("appid=mini-id&secret=mini-secret&"));
    }

    @Test void missingClientUsesMiniRefererOnlyForWeChat() {
        var auth = mock(AuthService.class);
        var controller = new AuthController(auth);
        var body = new AuthController.WechatLoginBody("code", null, "device");
        var request = new MockHttpServletRequest();
        request.addHeader("Referer", "https://servicewechat.com/wxexample/12/page-frame.html");
        controller.wechatLogin(body, request);
        verify(auth).loginWithWechat("code", "miniprogram", "device", request.getRemoteAddr());
        request.removeHeader("Referer");
        controller.wechatLogin(body, request);
        verify(auth).loginWithWechat("code", "app", "device", request.getRemoteAddr());
    }
}
