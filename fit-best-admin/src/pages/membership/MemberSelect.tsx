import { useEffect, useState } from 'react'
import { Select } from 'antd'
import http from '@/api/http'

type Member = { id: string; name: string; gym_name: string }

export default function MemberSelect({
  path,
  id,
  forTransfer = false,
  enabledOnly = false,
  value,
  onChange,
  exclude,
}: {
  path: string
  id?: string
  forTransfer?: boolean
  enabledOnly?: boolean
  value?: string
  onChange?: (id: string) => void
  exclude?: string
}) {
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<Member[]>([])
  const [busy, setBusy] = useState(false)
  const [offset, setOffset] = useState(0)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const ctl = new AbortController()
    setBusy(true)
    const timer = setTimeout(() => {
      void http
        .get<Member[]>(path + '/member-options', { signal: ctl.signal, params: { search, forTransfer, enabledOnly, offset } })
        .then((items) => {
          if (!ctl.signal.aborted) {
            setRows((previous) => (offset ? [...previous, ...items] : items))
            setMore(items.length === 50)
          }
        })
        .catch(() => {
          if (!ctl.signal.aborted) {
            if (!offset) setRows([])
            setMore(false)
          }
        })
        .finally(() => {
          if (!ctl.signal.aborted) setBusy(false)
        })
    }, 180)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [path, search, forTransfer, enabledOnly, offset])
  return (
    <Select
      id={id}
      aria-label={forTransfer ? '受让会员' : '选择会员'}
      placeholder={forTransfer ? '输入受让会员姓名' : '输入会员姓名'}
      value={value}
      onChange={onChange}
      loading={busy}
      style={{ width: '100%' }}
      showSearch={{
        filterOption: false,
        onSearch: (query) => {
          if (query !== search) {
            setSearch(query)
            setOffset(0)
            setMore(false)
            setRows([])
          }
        },
      }}
      onPopupScroll={(event) => {
        const list = event.currentTarget
        if (!busy && more && list.scrollHeight - list.clientHeight - list.scrollTop < 20) {
          setBusy(true)
          setOffset(rows.length)
        }
      }}
      options={rows
        .filter((row) => row.id !== exclude)
        .map((row) => ({
          value: row.id,
          label: row.name + ' · ' + row.gym_name + ' · ' + row.id.slice(-6),
        }))}
    />
  )
}
