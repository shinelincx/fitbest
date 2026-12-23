const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
config.watchFolders = ['src', 'native-assets', 'node_modules'].map(folder => path.resolve(__dirname, '..', folder))
module.exports = config
