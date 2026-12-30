// 路由只接受由十进制数字组成的正整数，拒绝指数、小数和超出安全范围的编号。
export function routeId(value: string | undefined | null) {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}
