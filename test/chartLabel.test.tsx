import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { BarChart } from '../client/mdx/BarChart.tsx'
import { chartLabel } from '../client/mdx/chartLabel.ts'
import { LineChart } from '../client/mdx/LineChart.tsx'

test('a chart is named by ariaLabel, then its title, then its kind', () => {
  expect(chartLabel('p99 latency', 'Latency', 'Line chart')).toBe('p99 latency')
  expect(chartLabel(undefined, 'Latency', 'Line chart')).toBe('Latency')
  expect(chartLabel('  ', 'Latency', 'Line chart')).toBe('Latency')
  expect(chartLabel(undefined, undefined, 'Line chart')).toBe('Line chart')
})

test('a value that is not text still gives a name', () => {
  // A bare `ariaLabel` in a plan arrives as true, and `ariaLabel={2026}` as a number.
  expect(chartLabel(true, undefined, 'Bar chart')).toBe('Bar chart')
  expect(chartLabel(null, undefined, 'Bar chart')).toBe('Bar chart')
  expect(chartLabel(2026, undefined, 'Bar chart')).toBe('2026')
})

test('both charts put the name on their figure', () => {
  expect(renderToStaticMarkup(<BarChart>{'1s, 12\n5s, 40'}</BarChart>)).toContain('<figure class="vlp-chart" aria-label="Bar chart">')
  expect(renderToStaticMarkup(<LineChart title="Latency">{'Mon, 32\nTue, 35'}</LineChart>)).toContain('<figure class="vlp-chart" aria-label="Latency">')
})
