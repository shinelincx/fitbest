package com.ifitbest.server.config;

import com.ifitbest.server.common.auth.Authed;
import com.ifitbest.server.common.auth.AuthedAdmin;
import com.ifitbest.server.common.auth.CurrentAdmin;
import com.ifitbest.server.common.auth.CurrentUser;
import com.ifitbest.server.common.auth.OptionalUser;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import java.lang.annotation.Annotation;
import org.springdoc.core.customizers.OperationCustomizer;
import org.springdoc.core.utils.SpringDocUtils;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.web.method.HandlerMethod;

@Configuration
public class OpenApiConfig {
    private static final String USER_BEARER = "userBearer";
    private static final String ADMIN_BEARER = "adminBearer";

    @Bean
    OpenAPI fitbestOpenApi() {
        return new OpenAPI()
            .info(new Info().title("Fitbest API").version("v1").description("Fitbest 统一服务接口文档"))
            .addServersItem(new Server().url("/").description("当前站点"))
            .components(new Components()
                .addSecuritySchemes(USER_BEARER, bearer("Fitbest 用户登录返回的 accessToken"))
                .addSecuritySchemes(ADMIN_BEARER, bearer("管理后台登录返回的 token")));
    }

    @Bean
    OperationCustomizer fitbestApiAuthentication() {
        SpringDocUtils.getConfig().addAnnotationsToIgnore(CurrentUser.class, CurrentAdmin.class);
        return (operation, handler) -> {
            if (hasAnnotation(handler, AuthedAdmin.class)) {
                operation.addSecurityItem(new SecurityRequirement().addList(ADMIN_BEARER));
            } else if (hasAnnotation(handler, Authed.class)) {
                operation.addSecurityItem(new SecurityRequirement().addList(USER_BEARER));
            } else if (hasAnnotation(handler, OptionalUser.class)) {
                operation.addSecurityItem(new SecurityRequirement());
                operation.addSecurityItem(new SecurityRequirement().addList(USER_BEARER));
            }
            return operation;
        };
    }

    private static boolean hasAnnotation(HandlerMethod handler, Class<? extends Annotation> type) {
        return handler.hasMethodAnnotation(type) || AnnotatedElementUtils.hasAnnotation(handler.getBeanType(), type);
    }

    private static SecurityScheme bearer(String description) {
        return new SecurityScheme().type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")
            .description(description);
    }
}
