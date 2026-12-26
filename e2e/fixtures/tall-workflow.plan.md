---
title: Tall workflow
summary: Twelve steps that run side by side.
mode: watch
---
# Tall workflow

<workflow id="flow" title="Expected execution">
```workflow
start | Start | work
part-1 | Part 1 | work
part-2 | Part 2 | work
part-3 | Part 3 | work
part-4 | Part 4 | work
part-5 | Part 5 | work
part-6 | Part 6 | work
part-7 | Part 7 | work
part-8 | Part 8 | work
part-9 | Part 9 | work
part-10 | Part 10 | work
part-11 | Part 11 | work
part-12 | Part 12 | work
end | End | work
--
start -> part-1
part-1 -> end
start -> part-2
part-2 -> end
start -> part-3
part-3 -> end
start -> part-4
part-4 -> end
start -> part-5
part-5 -> end
start -> part-6
part-6 -> end
start -> part-7
part-7 -> end
start -> part-8
part-8 -> end
start -> part-9
part-9 -> end
start -> part-10
part-10 -> end
start -> part-11
part-11 -> end
start -> part-12
part-12 -> end
```
</workflow>

<phase id="work" title="Work" status="pending">
Do the parts.
</phase>
