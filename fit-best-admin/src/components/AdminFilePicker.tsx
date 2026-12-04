import { useRef, useState } from 'react'
import { Button, Typography, Upload } from 'antd'
import { DeleteOutlined, FileImageOutlined, PlayCircleFilled, PlusOutlined } from '@ant-design/icons'

const imageTypes: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const videoTypes: Record<string, string> = { mp4: 'video/mp4' }
const fileTypes = {
  image: { extensions: imageTypes, maxBytes: 5 * 1024 ** 2, hint: 'JPG、PNG 或 WebP，单张不超过 5 MiB' },
  video: { extensions: videoTypes, maxBytes: 4 * 1024 ** 3, hint: 'MP4，单个不超过 4 GiB' },
}

type Props = {
  id: string
  kind: keyof typeof fileTypes
  label: string
  disabled?: boolean
  attachment?: {
    url?: string
    previewLabel: string
    removeLabel: string
    onPreview: () => void
    onRemove: () => void
    previewDisabled?: boolean
    removeDisabled?: boolean
  }
  onSelect: (file: File, contentType: string) => void
}

function Thumbnail({ kind, url }: Pick<Props, 'kind'> & { url?: string }) {
  const [failed, setFailed] = useState(false)
  return <>
    {url && !failed && (kind === 'image'
      ? <img className="admin-media-thumb-image" src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
      : <video className="admin-media-thumb-image" src={`${url.split('#')[0]}#t=0.1`} muted playsInline preload="metadata"
        aria-hidden="true" onError={() => setFailed(true)} />)}
    {kind === 'video' ? <PlayCircleFilled className="admin-media-thumb-play" aria-hidden="true" />
      : (!url || failed) && <FileImageOutlined aria-hidden="true" />}
  </>
}

export default function AdminFilePicker({ id, kind, label, disabled, onSelect, attachment }: Props) {
  const [error, setError] = useState('')
  const addButton = useRef<HTMLButtonElement | HTMLAnchorElement>(null)
  const { extensions, maxBytes, hint } = fileTypes[kind]
  const mimes = Object.values(extensions)
  const accept = [...mimes, ...Object.keys(extensions).map(extension => `.${extension}`)].join(',')
  return <div className="admin-file-picker">
    <div className="admin-media-tiles">
      <Upload id={id} accept={{ format: accept, filter: 'native' }} disabled={disabled} maxCount={1} showUploadList={false} beforeUpload={file => {
        const contentType = file.type || extensions[file.name.split('.').pop()?.toLowerCase() ?? '']
        if (!mimes.includes(contentType)) setError('文件格式不支持，请重新选择。')
        else if (!file.size || file.size > maxBytes) setError('文件为空或超出大小限制，请重新选择。')
        else {
          setError('')
          onSelect(file, contentType)
        }
        return Upload.LIST_IGNORE
      }}>
        <Button ref={addButton} type="dashed" className="admin-media-tile admin-media-add" disabled={disabled}
          icon={<PlusOutlined aria-hidden="true" />} aria-label={label} title={label}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`} />
      </Upload>
      {attachment && <div className="admin-media-thumb">
        <Button className="admin-media-tile admin-media-thumb-preview" disabled={attachment.previewDisabled}
          aria-label={attachment.previewLabel} title={attachment.previewLabel} aria-haspopup="dialog" onClick={attachment.onPreview}>
          <Thumbnail key={attachment.url} kind={kind} url={attachment.url} />
        </Button>
        <Button size="small" type="text" danger className="admin-media-thumb-remove" disabled={attachment.removeDisabled}
          icon={<DeleteOutlined aria-hidden="true" />} aria-label={attachment.removeLabel} title={attachment.removeLabel}
          onClick={() => { setError(''); attachment.onRemove(); addButton.current?.focus() }} />
      </div>}
    </div>
    <Typography.Text id={`${id}-hint`} type="secondary">{hint}</Typography.Text>
    {error && <Typography.Text id={`${id}-error`} type="danger" role="alert">{error}</Typography.Text>}
  </div>
}
