import { useEffect, useState } from 'react'
import { Alert, Button, Card, Col, Form, Input, InputNumber, Modal, Row, Space, Table, Tabs, Tag, Typography, message } from 'antd'
import {
  appReleasesApi,
  type AppRelease,
  type AppReleaseChannel,
  type ReleaseContent,
  type ReleasePlatform,
} from '@/api/appReleases'

const platforms = { ios: 'iOS', android: 'Android' }
const languages = [
  ['zh-CN', '简体中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어'],
  ['es', 'Español'], ['de', 'Deutsch'], ['fr', 'Français'],
]
const statuses = {
  draft: { label: '草稿', color: 'default' },
  enabled: { label: '已发布', color: 'green' },
  disabled: { label: '已停用', color: 'default' },
}
const PAGE_SIZE = 20
const MAX_BUILD = 2_100_000_000
const MAX_NOTE = 4000

function ReleaseEditor({ platform, release, onClose, onSaved }: {
  platform: ReleasePlatform
  release?: AppRelease
  onClose: () => void
  onSaved: () => void
}) {
  const [form] = Form.useForm<ReleaseContent>()
  const [busy, setBusy] = useState(false)
  const [locale, setLocale] = useState('zh-CN')
  const identityLocked = release !== undefined && release.status !== 'draft'

  async function save(content: ReleaseContent) {
    setBusy(true)
    try {
      if (release) await appReleasesApi.edit(release, content)
      else await appReleasesApi.create(platform, content)
      onSaved()
    } catch {
      // Preserve the form so the operator can correct the error.
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title={`${platforms[platform]} · ${release ? '编辑版本' : '新增版本'}`}
      onCancel={busy ? undefined : onClose} onOk={form.submit}
      okText={identityLocked ? '保存' : '保存草稿'} cancelText="取消" confirmLoading={busy}
      closable={!busy} cancelButtonProps={{ disabled: busy }} mask={{ closable: false }}>
      <Form form={form} layout="vertical" disabled={busy} initialValues={release} onFinish={save}
        onFinishFailed={({ errorFields }) => {
          const field = errorFields.find(({ name }) => name[0] === 'notes')
          if (field) setLocale(String(field.name[1]))
        }}>
        <Row gutter={16}>
          <Col xs={24} sm={12}>
            <Form.Item name="versionName" label="版本名称"
              rules={[{ required: true, whitespace: true, message: '请输入版本名称' }]}>
              <Input disabled={identityLocked} maxLength={64} placeholder="例如 1.0.12" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="buildNumber" label="内部版本号" rules={[
              { required: true, message: '请输入安装包的内部版本号' },
              { type: 'integer', min: 1, max: MAX_BUILD, message: '请输入有效的正整数' },
            ]}>
              <InputNumber disabled={identityLocked} min={1} max={MAX_BUILD} changeOnBlur={false}
                style={{ width: '100%' }} />
            </Form.Item>
          </Col>
        </Row>
        <Tabs activeKey={locale} onChange={setLocale} items={languages.map(([code, name]) => ({
          key: code,
          label: name,
          forceRender: true,
          children: (
            <Form.Item name={['notes', code]} label={`${name}更新说明`}
              rules={code === 'zh-CN' ? [{ required: true, whitespace: true, message: '请填写简体中文更新说明' }] : []}>
              <Input.TextArea rows={5} maxLength={MAX_NOTE} showCount />
            </Form.Item>
          ),
        }))} />
      </Form>
    </Modal>
  )
}

function DownloadEditor({ channel, onClose, onSaved }: {
  channel: AppReleaseChannel
  onClose: () => void
  onSaved: () => void
}) {
  const [form] = Form.useForm<{ downloadUrl: string }>()
  const [busy, setBusy] = useState(false)

  async function save({ downloadUrl }: { downloadUrl: string }) {
    setBusy(true)
    try {
      await appReleasesApi.saveDownload(channel, downloadUrl.trim())
      onSaved()
    } catch {
      // Keep the address in the form for correction.
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title={`${platforms[channel.platform]} 下载地址`}
      onCancel={busy ? undefined : onClose} onOk={form.submit} okText="保存" cancelText="取消"
      confirmLoading={busy} closable={!busy} cancelButtonProps={{ disabled: busy }} mask={{ closable: false }}>
      <Form form={form} layout="vertical" disabled={busy} onFinish={save}
        initialValues={{ downloadUrl: channel.downloadUrl ?? '' }}>
        <Form.Item name="downloadUrl" label="HTTPS 下载地址" extra="该平台的更新提示共用此地址。"
          rules={[
            { required: true, whitespace: true, message: '请输入下载地址' },
            { pattern: /^https:\/\//i, transform: (value: string) => value.trim(), message: '请输入 HTTPS 链接' },
          ]}>
          <Input maxLength={2000} inputMode="url" placeholder="https://" />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export default function AppReleases() {
  const [modal, modalContext] = Modal.useModal()
  const [feedback, feedbackContext] = message.useMessage()
  const [platform, setPlatform] = useState<ReleasePlatform>('ios')
  const [page, setPage] = useState(1)
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState<Awaited<ReturnType<typeof appReleasesApi.list>>>()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [editor, setEditor] = useState<{ platform: ReleasePlatform; release?: AppRelease }>()
  const [download, setDownload] = useState<AppReleaseChannel>()

  function reload() {
    setLoading(true)
    setFailed(false)
    setRefresh(value => value + 1)
  }

  useEffect(() => {
    const request = new AbortController()
    void appReleasesApi.list(platform, page, PAGE_SIZE, request.signal)
      .then(setResult)
      .catch(() => { if (!request.signal.aborted) setFailed(true) })
      .finally(() => { if (!request.signal.aborted) setLoading(false) })
    return () => request.abort()
  }, [platform, page, refresh])

  function changeStatus(release: AppRelease) {
    const enabled = release.status !== 'enabled'
    const action = release.status === 'draft' ? '发布' : enabled ? '启用' : '停用'
    modal.confirm({
      title: `${action} ${platforms[release.platform]} ${release.versionName}？`,
      content: enabled
        ? '该版本启用后，将按内部版本号参与该平台的更新检测。请确认安装包已可下载。'
        : '停用后，该平台将采用仍启用的最高版本。',
      okText: `确认${action}`,
      cancelText: '取消',
      focusable: { autoFocusButton: 'cancel' },
      onOk: async () => {
        await appReleasesApi.setEnabled(release, enabled)
        feedback.success(`已${action}版本 ${release.versionName}`)
        reload()
      },
    })
  }

  return (
    <div className="admin-overview">
      {modalContext}
      {feedbackContext}
      <Row gutter={[16, 16]}>
        {result?.channels.map(channel => (
          <Col key={channel.platform} xs={24} md={12}>
            <Card title={<h2 className="admin-panel-title">{platforms[channel.platform]} 当前生效版本</h2>}
              extra={<Button type="link" onClick={() => setDownload(channel)}>配置下载地址</Button>}>
              <Typography.Title level={3} style={{ margin: '0 0 8px' }}>
                {channel.effectiveVersion
                  ? `${channel.effectiveVersion.versionName}（${channel.effectiveVersion.buildNumber}）`
                  : '暂无生效版本'}
              </Typography.Title>
              <Typography.Text type="secondary" style={{ overflowWrap: 'anywhere' }}>
                {channel.downloadUrl ?? '下载地址未配置'}
              </Typography.Text>
            </Card>
          </Col>
        ))}
      </Row>
      {failed && <Alert type="error" showIcon title="无法加载发布记录"
        action={<Button onClick={reload}>重试</Button>} />}
      <Card title={<h2 className="admin-panel-title">发布记录</h2>}
        extra={<Button type="primary" disabled={loading || failed} onClick={() => setEditor({ platform })}>新增版本</Button>}>
        <Tabs activeKey={platform} onChange={key => {
          setPlatform(key === 'ios' ? 'ios' : 'android')
          setPage(1)
          setLoading(true)
          setFailed(false)
        }} items={Object.entries(platforms).map(([key, label]) => ({ key, label }))} />
        <Table<AppRelease> rowKey="id" dataSource={loading || failed ? [] : result?.items} loading={loading}
          scroll={{ x: 680 }}
          pagination={{ current: page, total: result?.total ?? 0, pageSize: PAGE_SIZE, showSizeChanger: false, onChange: next => {
            if (next === page) return
            setLoading(true)
            setFailed(false)
            setPage(next)
          } }}
          columns={[
            { title: '版本名称', dataIndex: 'versionName', width: 128 },
            { title: '内部版本号', dataIndex: 'buildNumber', width: 112 },
            { title: '状态', width: 94, render: (_, release) => {
              const status = statuses[release.status]
              return <Tag color={status.color}>{status.label}</Tag>
            } },
            { title: '已配置语言', render: (_, release) =>
              languages.filter(([code]) => release.notes[code]).map(([code]) => code).join(' / ') },
            { title: '创建时间', width: 170, render: (_, release) => new Date(release.createdAt).toLocaleString() },
            { title: '操作', width: 146, render: (_, release) => (
              <Space size={4}>
                <Button type="link" size="small" onClick={() => setEditor({ platform: release.platform, release })}>编辑</Button>
                <Button type="link" size="small" danger={release.status === 'enabled'} onClick={() => changeStatus(release)}>
                  {release.status === 'draft' ? '发布' : release.status === 'enabled' ? '停用' : '启用'}
                </Button>
              </Space>
            ) },
          ]} />
      </Card>
      {editor && <ReleaseEditor {...editor} onClose={() => setEditor(undefined)} onSaved={() => {
        if (!editor.release) setPage(1)
        feedback.success(editor.release && editor.release.status !== 'draft' ? '更新说明已保存' : '版本草稿已保存')
        setEditor(undefined)
        reload()
      }} />}
      {download && <DownloadEditor channel={download} onClose={() => setDownload(undefined)} onSaved={() => {
        feedback.success('平台下载地址已更新')
        setDownload(undefined)
        reload()
      }} />}
    </div>
  )
}
