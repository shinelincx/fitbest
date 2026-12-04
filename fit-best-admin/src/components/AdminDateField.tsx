import { DatePicker } from 'antd'
import dayjs from 'dayjs'
import { adminDateFormat, preventPickerSubmit } from '@/utils/formDates'

type Props = {
  id?: string
  value?: string
  disabled?: boolean
  onChange?: (value: string) => void
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
}

export default function AdminDateField({ value, onChange, ...props }: Props) {
  return <DatePicker {...props} className="admin-form-control" format={adminDateFormat} onKeyDown={preventPickerSubmit}
    value={value ? dayjs(value) : null} onChange={date => onChange?.(date?.format(adminDateFormat) ?? '')} />
}
