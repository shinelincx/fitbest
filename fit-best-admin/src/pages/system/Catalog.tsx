import { useEffect, useState } from 'react'
import { Button, Card, Form, Input, InputNumber, Modal, Space, Switch, Table, Tag, Typography, message } from 'antd'
import Regions from './Regions'
import { systemApi, type MachineTypeItem } from '@/api/system'

export default function Catalog() {
  const [messages, messageContext] = message.useMessage()
  const [rows, setRows] = useState<MachineTypeItem[]>([])
  const [editing, setEditing] = useState<MachineTypeItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [form] = Form.useForm<MachineTypeItem>()

  async function load() {
    setLoading(true)
    try {
      setRows(await systemApi.machineTypes())
    } catch {
      // API 拦截器显示错误。
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  async function saveType(values: MachineTypeItem) {
    if (!editing) return
    setSaving(true)
    try {
      await systemApi.updateMachineType({ ...values, code: editing.code })
      messages.success('字典项已保存')
      setEditing(null)
      await load()
    } catch {
      // API 拦截器显示错误。
    } finally {
      setSaving(false)
    }
  }

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      {messageContext}
      <Typography.Title level={4} style={{ margin: 0 }}>数据字典</Typography.Title>
      <Card title="器械类型" extra={<Button onClick={load}>刷新</Button>}>
        <Table<MachineTypeItem> rowKey="code" dataSource={rows} loading={loading} pagination={false} columns={[
          { title: '代码', dataIndex: 'code', render: code => <Typography.Text code>{code}</Typography.Text> },
          { title: '名称', dataIndex: 'label' },
          { title: '排序', dataIndex: 'sortOrder' },
          { title: '新增可选', dataIndex: 'selectable', render: value => <Tag color={value ? 'green' : 'default'}>{value ? '是' : '否'}</Tag> },
          { title: '操作', render: (_, row) => <Button type="link" onClick={() => { form.setFieldsValue(row); setEditing(row) }}>编辑</Button> },
        ]} />
      </Card>
      <Regions />
      <Modal title={'编辑器械类型 ' + (editing?.code ?? '')} open={!!editing} forceRender
        onCancel={() => setEditing(null)} onOk={() => form.submit()} confirmLoading={saving}>
        <Form form={form} layout="vertical" onFinish={saveType} disabled={saving}>
          <Form.Item label="显示名称" name="label" rules={[{ required: true, whitespace: true }]}><Input maxLength={80} /></Form.Item>
          <Form.Item label="排序" name="sortOrder" rules={[{ required: true, type: 'integer', min: 0 }]}>
            <InputNumber min={0} max={2147483647} precision={0} />
          </Form.Item>
          <Form.Item label="可用于新增型号" name="selectable" valuePropName="checked"
            extra="关闭后，已有器械和训练记录仍可查看和导出。">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  )
}
