import { useEffect, useState } from 'react'
import { Select } from 'antd'
import http from '@/api/http'

type Member = { id: string; name: string; gym_name: string }

export default function MemberSelect({ path, forTransfer = false, value, onChange, exclude }: {
  path: string; forTransfer?: boolean; value?: string; onChange?: (id: string) => void; exclude?: string
}) {
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<Member[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const ctl = new AbortController()
    setBusy(true)
    const timer = setTimeout(() => {
      void http.get<Member[]>(path + '/member-options', { signal: ctl.signal, params: { search, forTransfer } })
        .then(items => { if (!ctl.signal.aborted) setRows(items) })
        .catch(() => { if (!ctl.signal.aborted) setRows([]) })
        .finally(() => { if (!ctl.signal.aborted) setBusy(false) })
    }, 180)
    return () => { clearTimeout(timer); ctl.abort() }
  }, [path, search, forTransfer])
  return <Select aria-label={forTransfer ? '受让会员' : '选择会员'} placeholder={forTransfer ? '输入受让会员姓名' : '输入会员姓名'}
    value={value} onChange={onChange} loading={busy} showSearch={{ filterOption: false, onSearch: setSearch }}
    options={rows.filter(row => row.id !== exclude).map(row => ({
      value: row.id, label: row.name + ' · ' + row.gym_name + ' · ' + row.id.slice(-6),
    }))} />
}
