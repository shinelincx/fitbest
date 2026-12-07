package com.ifitbest.server.module.cm;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.ifitbest.server.common.error.BizException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Period;
import org.junit.jupiter.api.Test;

class CmReportProtocolTest {
    @Test
    void verifiesTheSharedV1FixtureAndRejectsIncompatibleOrAlteredCodes() throws Exception {
        ObjectMapper json = new ObjectMapper();
        var vectors = json.readTree(Files.readString(Path.of("..", "docs", "protocols", "cm-report", "v1", "vectors.json")));
        var request = vectors.path("register").path("request");
        var enrollment = request.path("reportSigning");
        String origin = vectors.path("origin").asText();
        String serial = request.path("accountId").asText();
        var valid = CmReportSigning.read(enrollment, origin, serial);
        assertThat(valid.rejection()).isNull();
        assertThat(json.valueToTree(valid.receipt(CmReportSigning.State.ACTIVE)).equals(
            vectors.at("/register/response/data/reportSigning"))).isTrue();
        assertThat(CmSignedReport.verify(valid.key(),
            vectors.at("/register/proofInput").asText().getBytes(StandardCharsets.US_ASCII),
            CmSignedReport.decodeBase64(enrollment.path("proof").asText(), 86))).isTrue();

        var rejected = vectors.path("rejected");
        assertThat(CmReportSigning.read(enrollment, rejected.path("wrongOrigin").asText(), serial).rejection())
            .isEqualTo(CmReportSigning.State.INVALID_PROOF);
        assertThat(CmReportSigning.read(enrollment, origin, rejected.path("wrongDevice").asText()).rejection())
            .isEqualTo(CmReportSigning.State.INVALID_PROOF);

        var parser = new CmMeasurements(null, null, null, null, null, json);
        var example = vectors.path("import");
        String code = example.at("/request/qrPayload").asText();
        assertThat(code).isEqualTo(example.path("signedInput").asText() + "." + example.path("signature").asText());
        var signed = CmSignedReport.read(code, parser);
        assertThat(signed.verifies(valid.key())).isTrue();
        assertThat(signed.content().path("metrics").size()).isEqualTo(41);
        assertThat(signed.measurementLocalDate()).isEqualTo(LocalDate.of(2025, 6, 15));
        assertThat(signed.issuedAt()).isBefore(Instant.parse(example.path("asOf").asText()));
        assertThat(signed.expiresAt()).isAfter(Instant.parse(example.path("asOf").asText()));
        var profile = example.path("currentProfile");
        assertThat(signed.age()).isEqualTo(Period.between(LocalDate.parse(profile.path("birthDate").asText()),
            signed.measurementLocalDate()).getYears());
        assertThat(signed.height()).isEqualTo(profile.path("heightCm").intValue());
        assertThat(CmSignedReport.read(rejected.path("alteredWeight").asText(), parser).verifies(valid.key())).isFalse();
        assertThatThrownBy(() -> CmSignedReport.read(rejected.path("unknownVersion").asText(), parser))
            .isInstanceOf(BizException.class);
        assertThatThrownBy(() -> CmSignedReport.read(rejected.path("malformedLegacyPreview").asText(), parser))
            .isInstanceOf(BizException.class);
    }

    @Test
    void extractsTheCanonicalHttpsOriginFromDeploymentConfiguration() {
        assertThat(CmReportSigning.httpsOrigin("HTTPS://CM-QA.EXAMPLE.TEST:443/fitbest/")).isEqualTo("https://cm-qa.example.test");
        assertThat(CmReportSigning.httpsOrigin("https://cm-qa.example.test:8443/")).isEqualTo("https://cm-qa.example.test:8443");
        assertThat(CmReportSigning.httpsOrigin("https://[2001:db8::1]:8443/")).isEqualTo("https://[2001:db8::1]:8443");
        assertThat(CmReportSigning.httpsOrigin("http://cm-qa.example.test")).isNull();
        assertThat(CmReportSigning.httpsOrigin("https://user@cm-qa.example.test")).isNull();
    }
}
