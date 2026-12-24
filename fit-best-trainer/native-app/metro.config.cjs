const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
config.watchFolders = ['src', 'native-assets', 'node_modules'].map(folder => path.resolve(__dirname, '..', folder))
// Gradle and CMake create thousands of transient directories during USB builds.
// Keep them out of Metro's Windows watcher without hiding JS dependencies.
config.resolver.blockList = [
  ...[config.resolver.blockList].flat().filter(Boolean),
  /[/\\](?:\.cxx|\.gradle|\.kotlin)(?:[/\\]|$)/,
  /[/\\]android[/\\](?:app[/\\])?build(?:[/\\]|$)/,
  /[/\\]native-app[/\\](?:dist|android|ios)(?:[/\\]|$)/,
]
module.exports = config
