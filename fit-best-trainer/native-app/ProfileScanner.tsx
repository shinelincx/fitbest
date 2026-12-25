import { useState } from 'react'
import { StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { MachineType } from '../src/types'
import BodyReports from './BodyReports'
import ScanFlow, { DeviceLogin, type ScanResult } from './ScanFlow'
import SharedWorkout from './SharedWorkout'
import type { ShareLink } from './shareLink'

type Destination = Exclude<ScanResult, { kind: 'equipment' }> | { kind: 'shared'; value: ShareLink }

export default function ProfileScanner({ onClose, onLogin, onConnected }: {
  onClose: () => void; onLogin: () => void; onConnected: (machine: MachineType) => void
}) {
  const [result, setResult] = useState<Destination>()

  function route(scan: ScanResult) {
    if (scan.kind === 'equipment') onConnected(scan.value)
    else setResult(scan)
  }

  // Replace the camera so returning from a result cannot scan the same code again.
  return <SafeAreaView edges={['top', 'bottom']} style={result ? styles.detail : styles.camera}>
    {!result ? <ScanFlow mode="scan" onClose={onClose} onRoute={route}
      onShare={value => setResult({ kind: 'shared', value })} />
      : result.kind === 'shared' ? <SharedWorkout {...result.value} onClose={onClose} />
      : result.kind === 'device-login' ? <DeviceLogin scanId={result.value} onClose={onClose} onLogin={onLogin} />
      : <BodyReports reportId={result.kind === 'report-view' ? result.value : undefined}
        draftId={result.kind === 'report-import' ? result.value : undefined} onClose={onClose} onLogin={onLogin} />}
  </SafeAreaView>
}

const styles = StyleSheet.create({
  camera: { flex: 1, backgroundColor: '#15161a' },
  detail: { flex: 1, backgroundColor: '#fff' },
})
