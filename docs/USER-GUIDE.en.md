# Rewind user guide

[Project home](../README.md) · [Русский](USER-GUIDE.md) · [Installation and backup](release/v1.0/INSTALL.md#english) · [Release notes](release/v1.0/RELEASE-NOTES.md#english)

## Get started

Open **How it works** on the first screen to try the isolated Atlas demo. It contains six captured versions. Return to the main window before adding your own projects. Use **Add project** or drop a folder onto the window. Rewind creates the first snapshot automatically.

When you save a file, Rewind waits for ten seconds of inactivity before taking an automatic snapshot. Use **Snapshot** to create one immediately. Keep Rewind open while tracking changes. In Settings, set exclusions before you add a folder.

Inside a project, **Alt+1** opens history, **Alt+2** opens Git, **Alt+3** opens Variants, **Alt+4** opens Studio, **Alt+5** opens Overview, and **Alt+6** opens AI Context. **Ctrl+K** searches for commands and projects. **Ctrl+P** searches for a file in the current project.

![Rewind showing a captured frame, changed lines, and the snapshot timeline](screenshots/v1.0/en/workspace.png)

## Compare and restore code

Choose a snapshot from the timeline and select a comparison base. Turn on **All files** to browse the entire snapshot. The snapshot number indicates an archived version, and **Disk** indicates current contents. Viewing a snapshot leaves the files on disk intact. Use the context menu on one snapshot to choose it as the base, then select another.

Use the mouse wheel to zoom the timeline and drag to scroll. Hover over a snapshot to see its note and the first four changed paths. Sessions are separated by a break of more than 30 minutes or a change of day. Dates and times use your locale.

| Shortcut | Action |
| --- | --- |
| Left / Right | Move between visible snapshots |
| Space | Play or pause the timeline |
| Ctrl+F | Search history |
| Ctrl+B / Ctrl+Alt+B / Ctrl+J | Toggle the tree / inspector / timeline |
| Ctrl+Shift+B | Toggle bookmark |
| Ctrl+S | Focus the snapshot name. Enter saves it. |
| F7 / Shift+F7 | Go to the next / previous change in a file |
| Ctrl+Z | Preview undo for the last restore |

### Restore to a new folder

For a deleted file, select a snapshot from before the deletion. Show all files, choose the path, and restore the file to a new folder. Choose a parent folder outside tracked projects. Rewind creates a separate subfolder. Restoring a whole version to a new folder extracts the files saved in that snapshot.

### Restore in place

1. Save changes in your editor and stop other processes that are writing to the project. Rewind only sees files on disk.
2. Select a snapshot. Choose files from the tree or open an individual path. A full restore rewrites saved files and preserves additional paths on disk.
3. In the inspector, open **Restore version** and review the plan. The preview compares the selected source with the disk. An exclamation mark indicates a difference from the latest snapshot. For an existing text file, you can select groups of changed lines. Binary files are restored as a whole.
4. Confirm to create a protective snapshot and apply the checked changes. If files changed after preview, review the plan again. Use **Ctrl+Z** to preview undo. Removing a file created by the restore requires separate confirmation. Another restore replaces the available undo action. The protective snapshots remain in history.
5. If a restore is interrupted, reopen the project and review the rollback plan. Rewind preserves any later changes made by another process. If storage is full, increase the quota before retrying.

## Visual History

1. Start a trusted local development server yourself. Open the project timeline, then open its capture settings. Enter the local URL, such as `http://localhost:5173`, or use server detection. Check that the selected server belongs to the project.
2. Enter up to ten routes, one per line. Choose device presets, scale, and whether to capture the viewport or the full page. Increase the delay if your app takes longer to refresh.
3. Taking a capture creates a source snapshot and queues screenshots. Automatic capture is configured per project. If the server is unavailable, the source snapshot is still saved. A frame needs to be captured while that version is running.
4. In the timeline, choose a route and device, then select a snapshot. Use the arrow keys to step, **Space** to play, and **F** for full screen. The range controls support repeat and skipping adjacent duplicate frames. The **Δ** control lists changed paths and opens the corresponding code.
5. In **Gallery**, select two frames and open **Compare**. Selection stays in place when you change filters. In addition to side by side, compatible frames support a draggable divider, overlay, blink, and Pixel Diff. Scroll to zoom and drag to pan. Pixel Diff tolerance ranges from 0 to 255 per channel. Frames of different sizes, scales, or capture types can be compared side by side.
6. Export a PNG or use the gallery context menu to export the original. Favoriting a frame protects it and its snapshot. Capture settings show storage usage and can remove old, unfavorited frames after confirmation. Removing a snapshot from storage also removes its associated frames.

![Visual History comparing two project screenshots side by side](screenshots/v1.0/en/comparison.png)

Capture runs in an isolated Chromium session. The server must use HTTP on `localhost`, `127.0.0.1`, or `[::1]`. Requests to another origin are restricted. Screenshots can contain information from a page that is outside the source file exclusions.

### Pick a component and prepare AI context

Open a saved frame and press **Ctrl+Shift+C**. Select an element, inspect its likely source component, and compare versions. For an older frame without structure data, draw a region and link the source file manually.

In **AI Context**, select the component and the A and B versions, review related files, and choose a task. Generate the local context and review the payload before copying. To receive a response in Rewind, configure a provider and open **AI Workspace**. Sending the request and writing proposed edits to disk require separate confirmation. Verify the destination, model, and exact request body before sending.

## Git and variants

Add the root of a working tree. Rewind checks for Git for Windows on `PATH` and in standard install locations. Local snapshots, independent copies, comparisons, and transfers also work without Git.

1. In Git, choose a branch to inspect its latest commit without switching the working copy. Select a commit hash to copy it. Use **F5** to refresh and **Ctrl+F** to search the loaded history. Select a commit as a comparison base from its context menu. Existing remote references are read locally.
2. In Variants, press **Ctrl+Shift+N** or choose to create a variant from an existing card. Set the source, name, color, and a parent folder outside your tracked projects. Rewind creates a separate `Rewind-…` folder with excluded files skipped. You can also create a variant from an older Git commit.
3. For an eligible Git commit, choose Worktree to share objects and references while keeping a separate index and HEAD. If there are omitted paths, use an independent copy. Start the server and install dependencies yourself when needed. Configure capture separately for each variant.
4. From Variants, open **Compare** and choose source A and destination B. Compare a frame from each history to see UI changes. In the code view, compare the live folders and choose files or changed lines to transfer. Review the plan before applying. Extra files in B remain in place. The most recent write to B can be undone.
5. Archiving pauses tracking. To remove an archived variant, stop external writes and confirm its name. Rewind verifies ownership and checks for changes, then moves the folder to a nearby `Rewind-Removed-…` directory. You can return it from the trash. It still occupies disk space.

## Timelapse Studio

Open a project and press **Alt+4**. Studio uses Visual History frames. Editing, preview, and PNG export are available out of the box. For MP4, WebM, and GIF export, install FFmpeg with libx264, libvpx-vp9, and GIF support, add it to `PATH`, and restart Rewind.

1. Choose a project or variant, route, device, and optional date range. **Assemble** replaces the edit with the selected sequence. Choose individual thumbnails to add them to the edit. For a side-by-side video, add one frame from each variant and choose **Before / After**.
2. Choose a preset and set the transition, background, layout, and layers. Review the frames and captions before sharing the export. You can hide the Rewind signature in the layers settings.
3. Use **Space** to play, the arrow keys to step by frame, and **F** for full screen. The editing timeline supports scrolling, **Ctrl+wheel** to zoom, dragging, and trimming. Set the hold time next to a snapshot number. Use **Σ** to set the full duration in seconds, then move focus to apply the input.
4. Remove duplicate frames or raise the **Δ** threshold to remove frames with too little visual change. Use **Ctrl+Z** and **Ctrl+Y** to undo and redo edits.
5. Give the edit a title. The save icon stores a named draft. The star action stores a style. Both can be loaded from **Drafts**. Rewind also saves the current edit for the project. Drafts refer to frames in Visual History. Favorite the frames you want to keep before cleaning up.
6. In **Output**, set the format, resolution, frame rate, and quality. Choose **Export** and select a destination folder. You can navigate elsewhere while encoding. Wait for export to finish before closing Rewind. PNG export saves the current frame.

![Timelapse Studio with the Rewind Signature preset and video export options](screenshots/v1.0/en/studio.png)

## History, storage, and privacy

- Use a snapshot note to change its name and description. File history lists recorded additions, changes, and deletions. The paths before and after a rename have separate histories.
- In **Storage**, you can check the database and SHA-256 digests of the stored source objects. If validation fails, close Rewind and copy the database before investigating.
- Review the snapshot IDs and dates before confirming cleanup. The latest, manual, pinned, named, and annotated snapshots are protected. SQLite can reuse freed pages, so the file on disk may keep its current size. When the storage quota is full, increase it or remove unneeded automatic snapshots before saving again.
- The SQLite databases are local and unencrypted. Filename filters cannot detect secrets in arbitrary source files. Adding exclusions does not remove existing snapshots. Keep independent backups of important projects.

© Radmir Akhtyamov. [License](../README.md#license)
