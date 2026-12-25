import { beforeEach, expect, it, vi } from 'vitest'
import { CameraPermissionError, pickProfileAvatar } from '../native-app/profileAvatar'

const picker = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}))
const image = vi.hoisted(() => ({
  manipulate: vi.fn(), crop: vi.fn(), resize: vi.fn(), renderAsync: vi.fn(), saveAsync: vi.fn(),
}))
vi.mock('expo-image-picker', () => picker)
vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: image.manipulate }, SaveFormat: { JPEG: 'jpeg' },
}))

const options = expect.objectContaining({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1] })
const prefix = 'data:image/jpeg;base64,'
const picked = (width: number, height: number) => ({
  canceled: false, assets: [{ uri: 'file:///photo.jpg', width, height }],
})

beforeEach(() => {
  vi.resetAllMocks()
  picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true })
  picker.launchCameraAsync.mockResolvedValue(picked(400, 400))
  picker.launchImageLibraryAsync.mockResolvedValue(picked(600, 400))
  image.manipulate.mockReturnValue(image)
  image.crop.mockReturnThis()
  image.resize.mockReturnThis()
  image.renderAsync.mockResolvedValue({ saveAsync: image.saveAsync })
  image.saveAsync.mockResolvedValue({ base64: 'YWJj' })
})

it('拒绝相机权限时不打开相机或相册', async () => {
  picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false })
  await expect(pickProfileAvatar('camera')).rejects.toThrow(CameraPermissionError)
  expect(picker.launchCameraAsync).not.toHaveBeenCalled()
  expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled()
})

it('授权后拍照，正方形照片直接缩放为 128 像素的 JPEG 头像', async () => {
  await expect(pickProfileAvatar('camera')).resolves.toBe(prefix + 'YWJj')
  expect(picker.requestCameraPermissionsAsync).toHaveBeenCalledBefore(picker.launchCameraAsync)
  expect(picker.launchCameraAsync).toHaveBeenCalledWith(options)
  expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled()
  expect(image.manipulate).toHaveBeenCalledWith('file:///photo.jpg')
  expect(image.crop).not.toHaveBeenCalled()
  expect(image.resize).toHaveBeenCalledWith({ width: 128, height: 128 })
  expect(image.saveAsync).toHaveBeenCalledWith(expect.objectContaining({ format: 'jpeg', base64: true }))
})

it.each([
  [601, 400, 100, 0],
  [400, 601, 0, 100],
])('相册 %i × %i 图片居中裁正方形后缩放，无需相机权限', async (width, height, originX, originY) => {
  picker.launchImageLibraryAsync.mockResolvedValue(picked(width, height))
  await expect(pickProfileAvatar('library')).resolves.toBe(prefix + 'YWJj')
  expect(picker.requestCameraPermissionsAsync).not.toHaveBeenCalled()
  expect(picker.launchImageLibraryAsync).toHaveBeenCalledWith(options)
  expect(image.crop).toHaveBeenCalledWith({ originX, originY, width: 400, height: 400 })
  expect(image.crop).toHaveBeenCalledBefore(image.resize)
  expect(image.resize).toHaveBeenCalledWith({ width: 128, height: 128 })
})

it.each(['camera', 'library'] as const)('取消 %s 时不处理图片', async source => {
  const launch = source === 'camera' ? picker.launchCameraAsync : picker.launchImageLibraryAsync
  launch.mockResolvedValue({ canceled: true, assets: null })
  await expect(pickProfileAvatar(source)).resolves.toBeUndefined()
  expect(image.manipulate).not.toHaveBeenCalled()
})

it('头像大小包含 data URL 前缀，首次超限会重新压缩再返回', async () => {
  const fitting = 'A'.repeat(65536 - prefix.length)
  image.saveAsync.mockResolvedValueOnce({ base64: fitting + 'A' }).mockResolvedValueOnce({ base64: fitting })
  const avatar = await pickProfileAvatar('library')
  expect(image.saveAsync).toHaveBeenCalledTimes(2)
  expect(avatar).toHaveLength(65536)
  expect(avatar).toBe(prefix + fitting)
})

it('图片缺少有效尺寸时拒绝处理', async () => {
  picker.launchImageLibraryAsync.mockResolvedValue(picked(0, 400))
  await expect(pickProfileAvatar('library')).rejects.toThrow()
  expect(image.manipulate).not.toHaveBeenCalled()
})

it('编码缺失或再次压缩仍超限时拒绝返回无效头像', async () => {
  image.saveAsync.mockResolvedValue({})
  await expect(pickProfileAvatar('library')).rejects.toThrow()
  image.saveAsync.mockResolvedValue({ base64: 'A'.repeat(65536) })
  await expect(pickProfileAvatar('library')).rejects.toThrow()
})
