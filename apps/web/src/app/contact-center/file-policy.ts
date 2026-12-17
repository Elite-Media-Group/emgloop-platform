export function validDocument(name: string, bytes: Uint8Array) {
  if (
    !bytes.length ||
    bytes.length > 2097152 ||
    !/^[-a-zA-Z0-9_ () .]{1,120}\.(pdf|png|jpe?g)$/i.test(name)
  )
    return false;
  const signature = /\.pdf$/i.test(name)
    ? [37, 80, 68, 70, 45]
    : /\.png$/i.test(name)
      ? [137, 80, 78, 71, 13, 10, 26, 10]
      : [255, 216, 255];
  return signature.every((n, i) => bytes[i] === n);
}
