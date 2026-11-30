---
picovoxel: patch
---

`picovoxel/interrupt` now moves the cancel word forward only. A late cancel of an older epoch no longer replaces a newer one, and `begin()` drops a cancel left from before the epoch counter wrapped. `shared` no longer reads the `SharedArrayBuffer` global.
