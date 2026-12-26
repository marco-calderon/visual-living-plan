---
title: Branches and loops
summary: A choice, three steps side by side, a return to an earlier step, and a step that repeats.
mode: watch
---
# Branches and loops

<workflow id="flow" title="Expected execution">
```workflow
start | Collect the requirements | work
choose | Choose a storage engine | work
small | Write the small version first | work
large | Write the large version with every option | work
docs | Write the documents | work
join | Join the parts | work
check | Run the checks | work
release | Release to everyone | work
--
start -> choose
choose -> small | small
choose -> large | large
choose -> docs
small -> join
large -> join
docs -> join
join -> check
check -> check | repeat
check -> choose | fix
join -> choose @ top>top | again
check -> release
start -> release
```
</workflow>

<phase id="work" title="Work" status="pending">
Do the parts.
</phase>
