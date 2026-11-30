import { useEffect, useState } from 'react'
import { Alert, Button, Card, Form, Input, message } from 'antd'
import { systemApi, type BusinessSettings } from '@/api/system'

export default function GymSettings() {
  const [messages, messageContext] = message.useMessage()
  const [settings, setSettings] = useState<BusinessSettings>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  async function load() {
    setLoading(true)
    try {
      setSettings(await systemApi.settings())
    } catch {
      // API 拦截器显示错误。
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  async function save(values: BusinessSettings) {
    setSaving(true)
    try {
      setSettings(await systemApi.updateSettings(values))
      messages.success('门店设置已保存')
    } catch {
      // 保留输入供修改。
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title="门店设置" loading={loading}>
      {messageContext}
      {settings ? (
        <Form<BusinessSettings> key={settings.defaultGymTimezone} layout="vertical" initialValues={settings}
          onFinish={save} disabled={saving}>
          <Form.Item label="新建门店默认时区" name="defaultGymTimezone" rules={[{ required: true }]}
            extra="使用 IANA 时区名称，例如 Asia/Shanghai。">
            <Input maxLength={80} style={{ maxWidth: 340 }} />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={saving}>保存设置</Button>
        </Form>
      ) : (
        <Alert showIcon type="error" title="无法加载门店设置"
          action={<Button onClick={load}>重试</Button>} />
      )}
    </Card>
  )
}
