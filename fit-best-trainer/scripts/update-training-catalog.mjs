import { writeFileSync } from 'node:fs'
import { MUSCLES } from '../src/openfit/upstream/frontend/src/lib/muscles.js'
import { EXDB } from '../src/openfit/upstream/frontend/src/lib/exercises-data.js'

const target = new URL('../../fitbest-server/src/main/resources/platform-training-builtin.json', import.meta.url)
const ids = EXDB.map(exercise => exercise.id).sort()
const groups = Array.from({ length: Math.ceil(ids.length / 24) }, (_, index) => ids.slice(index * 24, index * 24 + 24))
const taxonomy = key => [...new Set(EXDB.map(exercise => exercise[key]))].sort()
const lines = [
  '{',
  '  "ids": [',
  groups.map(group => '    ' + group.map(id => JSON.stringify(id)).join(', ')).join(',\n'),
  '  ],',
  '  "bodyParts": ' + JSON.stringify(taxonomy('bp')) + ',',
  '  "equipment": ' + JSON.stringify(taxonomy('eq')) + ',',
  '  "muscles": ' + JSON.stringify(MUSCLES),
  '}',
]
writeFileSync(target, lines.join('\n') + '\n')
