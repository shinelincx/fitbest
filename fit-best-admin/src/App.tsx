import { useEffect, useState } from 'react'
import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { RouterProvider } from 'react-router-dom'
import { router } from './router'

const theme = {
  token: {
    colorPrimary: '#D51B0E',
    colorPrimaryHover: '#BD170C',
    colorPrimaryActive: '#A1140A',
    colorLink: '#D51B0E',
    colorLinkHover: '#BD170C',
    colorLinkActive: '#A1140A',
    colorTextSecondary: '#595959',
    colorTextPlaceholder: '#676975',
    borderRadius: 8,
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
  },
  components: {
    Input: { colorBorder: '#8a8b93' },
    Select: { colorBorder: '#8a8b93' },
    DatePicker: { colorBorder: '#8a8b93' },
    Tag: { colorSuccess: '#205e3c', colorWarning: '#83400d', colorInfo: '#285896', colorError: '#aa2319' },
    Table: { headerBg: '#f7f7f9', headerColor: '#42434b', rowHoverBg: '#fbf6f6' },
    Layout: {
      headerBg: '#ffffff',
      siderBg: '#0f1115',
      bodyBg: '#fafafb',
    },
    Menu: {
      darkItemBg: 'transparent',
      darkSubMenuItemBg: 'transparent',
      darkItemSelectedBg: 'rgba(240,24,8,0.16)',
      darkItemSelectedColor: '#FF5B4D',
      darkItemHoverBg: 'rgba(255,255,255,0.05)',
      darkItemHoverColor: '#f5f5f5',
      darkItemColor: '#8c8c8c',
      itemHeight: 40,
      itemBorderRadius: 6,
    },
  },
}

export default function App() {
  const [reduceMotion, setReduceMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = (event: MediaQueryListEvent) => setReduceMotion(event.matches)
    preference.addEventListener('change', update)
    return () => preference.removeEventListener('change', update)
  }, [])

  return (
    <ConfigProvider locale={zhCN} button={{ autoInsertSpace: false }} theme={{ ...theme, token: { ...theme.token, motion: !reduceMotion } }}>
      <RouterProvider router={router} />
    </ConfigProvider>
  )
}
