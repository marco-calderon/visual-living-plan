---
title: Chart labels
summary: Charts written with and without a label.
---

First paragraph.

<BarChart>
1s, 12
5s, 40
</BarChart>

<BarChart title="Rejects by window">
1s, 12
5s, 40
</BarChart>

<LineChart>
Mon, 32
Tue, 35
</LineChart>

<LineChart title="Latency in ms" ariaLabel="p99 latency by day">
Mon, 32
Tue, 35
</LineChart>

Last paragraph.

<phase id="measure" title="Measure" status="active">
Read the charts.
</phase>

<workflow id="flow" title="Flow">
measure | Measure | measure
</workflow>
