// Aislar la URL efímera de la instrumentación de red y sesión de la ventana.
self.onmessage = ({ data: { file, url, key } }) => {
  const request = new XMLHttpRequest()
  request.open('PUT', url)
  request.timeout = 150000
  request.setRequestHeader('Content-Type', file.type)
  request.setRequestHeader('x-upsert', 'false')
  if (key) request.setRequestHeader('apikey', key)
  request.upload.onprogress = (e) => {
    if (e.lengthComputable) self.postMessage({ progress: Math.round((100 * e.loaded) / e.total) })
  }
  request.onloadend = () => self.postMessage({ status: request.status })
  request.send(file)
}
