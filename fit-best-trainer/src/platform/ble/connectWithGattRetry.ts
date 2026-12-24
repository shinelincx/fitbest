// Both Android bridges release a failed GATT connection. Retry the initial
// connection only, before discovery or any equipment commands can run.
export async function connectWithGattRetry<T>(
  platform: string,
  connect: () => Promise<T>,
  isGatt133: (error: unknown) => boolean,
  isCancelled?: () => boolean,
): Promise<T> {
  if (isCancelled?.()) throw new Error('BLE connection cancelled')
  try {
    return await connect()
  } catch (error) {
    if (platform !== 'android' || !isGatt133(error) || isCancelled?.()) throw error
    await new Promise<void>(resolve => setTimeout(resolve, 750))
    if (isCancelled?.()) throw error
    return connect()
  }
}
