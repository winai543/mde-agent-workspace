import { createEngine } from '@winai/mde'
import { mdeUI } from '@winai/mde/ui'
import type { MdeTheme } from '../types'

const output = document.getElementById('mde-output')
const data = document.getElementById('mde-source')

if (output && data?.textContent) {
  try {
    const { source, theme, allowDemos } = JSON.parse(data.textContent) as {
      source: string
      theme: MdeTheme
      allowDemos: boolean
    }
    createEngine().use(mdeUI).render(source, output, {
      theme,
      allowDemos,
      allowDatasetRequests: false,
      allowFormRequests: false,
    })
  } catch (error) {
    output.textContent = 'Unable to render this MDE document.'
    console.error(error)
  }
}
