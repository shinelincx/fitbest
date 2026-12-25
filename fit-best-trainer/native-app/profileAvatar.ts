import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, type ImagePickerOptions } from 'expo-image-picker'

export class CameraPermissionError extends Error {}

export async function pickProfileAvatar(source: 'camera' | 'library'): Promise<string | undefined> {
  if (source === 'camera' && !(await requestCameraPermissionsAsync()).granted) {
    throw new CameraPermissionError('请允许使用相机')
  }
  const options: ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1] }
  const result = await (source === 'camera' ? launchCameraAsync(options) : launchImageLibraryAsync(options))
  if (result.canceled) return
  const image = result.assets[0]
  if (!image?.uri || !image.width || !image.height) throw new Error('图片处理失败')

  const context = ImageManipulator.manipulate(image.uri)
  const side = Math.min(image.width, image.height)
  if (image.width !== image.height) {
    context.crop({ originX: Math.floor((image.width - side) / 2), originY: Math.floor((image.height - side) / 2),
      width: side, height: side })
  }
  context.resize({ width: 128, height: 128 })
  const rendered = await context.renderAsync()
  // PATCH /me limits the entire data URL, including the prefix, to 64 Ki characters.
  for (const compress of [0.82, 0.6]) {
    const file = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true })
    if (!file.base64) break
    const avatar = 'data:image/jpeg;base64,' + file.base64
    if (avatar.length <= 64 * 1024) return avatar
  }
  throw new Error('图片处理失败')
}
