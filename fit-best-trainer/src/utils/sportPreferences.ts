const sports = ['跑步', '骑行', '游泳', '力量训练', '团课', '瑜伽', '球类运动', '其他']

export function sportOptions(selected: readonly string[]) {
  return [...new Set([...sports, ...selected])]
}
