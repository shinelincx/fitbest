package com.ifitbest.server.module.dooraccess;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class DoorFaceQualityTest {
    @Test
    void readableImageWithoutAFaceFailsSemanticQuality() throws Exception {
        var buffer = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(320, 320, BufferedImage.TYPE_INT_RGB), "jpeg", buffer);
        var result = new DoorFaceQuality().assess(buffer.toByteArray());
        assertThat(result.passed()).isFalse();
        assertThat(result.reasons()).containsExactly("NO_FACE");
    }
}
