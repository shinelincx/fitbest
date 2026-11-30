package com.ifitbest.server.module.session;

import java.util.Arrays;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.ifitbest.server.common.error.BizException;

@Component
public class A1Acceptance {
    public static final String SERIAL = "FB-TM-001";
    private final boolean enabled;
    private final Set<UUID> accounts;

    public A1Acceptance(@Value("${FITBEST_A1_ACCEPTANCE_ENABLED:false}") boolean enabled,
                        @Value("${FITBEST_A1_ACCEPTANCE_USERS:}") String accounts) {
        this.enabled = enabled;
        this.accounts = Arrays.stream(accounts.split(",")).map(String::strip).filter(s -> !s.isEmpty())
            .map(UUID::fromString).collect(Collectors.toUnmodifiableSet());
    }

    public boolean allows(UUID user) {
        return enabled && accounts.contains(user);
    }

    public void require(UUID user) {
        if (!allows(user)) throw BizException.forbidden("当前账号未启用 A1 训练验收");
    }
}
