package com.ifitbest.server.module.dooraccess;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;

import com.ifitbest.server.common.error.BizException;
import org.opencv.core.*;
import org.opencv.imgcodecs.Imgcodecs;
import org.opencv.imgproc.Imgproc;
import org.opencv.objdetect.FaceDetectorYN;
import org.springframework.stereotype.Component;

@Component
class DoorFaceQuality {
    record Result(boolean passed, List<String> reasons) {}
    private FaceDetectorYN detector;

    synchronized Result assess(byte[] upload) {
        if (upload == null) throw BizException.badRequest("请选择人脸照片");
        byte[] jpeg = DoorAccessPhotos.normalize(upload);
        if (detector == null) {
            try {
                nu.pattern.OpenCV.loadLocally();
                try (var model = getClass().getResourceAsStream("/door-access/face_detection_yunet_2023mar.onnx")) {
                    if (model == null) throw new IOException("Missing face model");
                    var file = Files.createTempFile("fitbest-yunet-", ".onnx");
                    try {
                        Files.copy(model, file, StandardCopyOption.REPLACE_EXISTING);
                        detector = FaceDetectorYN.create(file.toString(), "", new Size(320,320), 0.8f, 0.3f, 20);
                    } finally {
                        Files.deleteIfExists(file);
                    }
                }
            } catch (IOException | RuntimeException | LinkageError e) {
                throw new BizException(503, "人脸质量检查暂不可用，请稍后重试");
            }
        }
        var data = new MatOfByte(jpeg);
        var faces = new Mat();
        Mat image = null;
        try {
            image = Imgcodecs.imdecode(data, Imgcodecs.IMREAD_COLOR);
            if (image.empty()) throw BizException.badRequest("无法读取照片");
            detector.setInputSize(image.size());
            detector.detect(image, faces);
            if (faces.rows() != 1) return new Result(false, List.of(faces.empty() ? "NO_FACE" : "MULTIPLE_FACES"));
            float[] face = new float[15];
            faces.get(0, 0, face);
            return measure(image, face);
        } catch (CvException e) {
            throw new BizException(503, "人脸质量检查暂不可用，请稍后重试");
        } finally {
            data.release();
            faces.release();
            if (image != null) image.release();
        }
    }

    private static Result measure(Mat image, float[] face) {
        var reasons = new ArrayList<String>();
        int left = (int) Math.floor(face[0]);
        int top = (int) Math.floor(face[1]);
        int right = (int) Math.ceil(face[0] + face[2]);
        int bottom = (int) Math.ceil(face[1] + face[3]);
        if (left < 0 || top < 0 || right > image.cols() || bottom > image.rows()
            || Math.min(right-left,bottom-top) < Math.min(100, Math.min(image.cols(),image.rows()) / 4)) {
            return new Result(false, List.of("FACE_FRAMING"));
        }
        var crop = new Mat(image, new Rect(left, top, right-left, bottom-top));
        var grey = new Mat();
        var resized = new Mat();
        var laplacian = new Mat();
        var mean = new MatOfDouble();
        var deviation = new MatOfDouble();
        try {
            Imgproc.cvtColor(crop, grey, Imgproc.COLOR_BGR2GRAY);
            double brightness = Core.mean(grey).val[0];
            if (brightness < 55 || brightness > 215) reasons.add("LIGHTING");
            Imgproc.resize(grey, resized, new Size(128,128));
            Imgproc.Laplacian(resized, laplacian, CvType.CV_64F);
            Core.meanStdDev(laplacian, mean, deviation);
            double contrast = deviation.toArray()[0];
            if (contrast * contrast < 45) reasons.add("BLUR");
            double eyeDistance = Math.abs(face[4] - face[6]);
            double eyeCenter = (face[4] + face[6]) / 2d;
            if (eyeDistance < face[2] * 0.22 || Math.abs(face[5]-face[7]) > eyeDistance * 0.26
                || Math.abs(face[8]-eyeCenter) > eyeDistance * 0.32) reasons.add("POSE");
            return new Result(reasons.isEmpty(), List.copyOf(reasons));
        } finally {
            crop.release();
            grey.release();
            resized.release();
            laplacian.release();
            mean.release();
            deviation.release();
        }
    }
}
