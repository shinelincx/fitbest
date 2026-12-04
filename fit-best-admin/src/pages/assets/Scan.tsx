import { useEffect, useId, useRef, useState } from 'react'
import { Html5Qrcode, Html5QrcodeSupportedFormats as Format } from 'html5-qrcode'

export default function Scan({ onRead }: { onRead: (s: string) => void }) {
  const [on, setOn] = useState(false),
    [error, setError] = useState('')
  const id = 'asset-scan-' + useId().replace(/[^A-Za-z0-9]/g, '')
  const callback = useRef(onRead)
  useEffect(() => {
    callback.current = onRead
  }, [onRead])
  useEffect(() => {
    if (!on) return
    let disposed = false
    const scanner = new Html5Qrcode(id, {
      formatsToSupport: [Format.QR_CODE, Format.CODE_128],
      verbose: false,
    })
    const ready = scanner.start(
      { facingMode: 'environment' },
      { fps: 10 },
      (code) => {
        if (!disposed) callback.current(code)
      },
      () => {}
    )
    ready.catch((e) => {
      if (!disposed) {
        setError('相机无法打开，请检查相机权限。' + String(e))
        setOn(false)
      }
    })
    return () => {
      disposed = true
      void ready.then(() => scanner.stop()).catch(() => {})
    }
  }, [id, on])
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError('')
          setOn(!on)
        }}
      >
        {on ? '关闭相机' : '相机扫码'}
      </button>
      <div id={id} />
      {error && <p role="alert">{error}</p>}
    </>
  )
}
