## Archiv

Archiv acts like a miniature http proxy, hooking into the chrome debugging api to save webpage content, enabling users
to replay it in high fidelity when offline. It is currently a proof of concept, and still has some rough edges.

### Usage

#### Capturing a webpage

1. Click the Archiv extension icon, and select `Capture`. If the button is disabled, it means the schema is not currently
supported
2. Any resource loaded from that point on will be saved. Note that a banner will appear over every tab in the session to indicate that the browser is being debugged, however only resources
loaded from the original tab will be saved.
3. To stop saving resources, either quit debugging through the browser's displayed banner, or press `Stop` in the Archiv's
popup menu.

#### Replaying a webpage

1. Navigate to the website that has been previously saved.
2. Click the Archiv extension icon to display the popup menu. If the replay button is not disabled, an archive exists and can be replayed.
3. Press the `Replay` button.
4. Any resource loaded from that point on will be loaded from the archive. Note that a banner will appear over every tab in the session to indicate that the browser is being debugged, however only resources
loaded from the original tab will be loaded from the archive.
5. To stop loading from the archive, either quit debugging through the browser's displayed banner, or press `Stop` in Archiv's
popup menu.

#### Viewing saved resources

1. Click the Archiv extension icon to display the popup menu, and press the options button, or use the browser's native menus to open the extension's options menu
2. Resources are categorized by the webpage which initially loaded them. To see the individual links for a group, select the group's `Load Items` button.
3. To remove a resource, press the resource's `Delete` button. To remove all the resources for a group, press the group's `Delete Group` button

#### Settings

1. webpackHashFix
   - Removes the hash from the end of filenames, fixing sites such as `turbowarp.org`.
   - Applies to capture and playback.

### Yet to be implemented

- Multiple archives for one webpage, and the associated UI to navigate them
- Settings, such as webpackHashFix, being saved in each individual archive
  - We're currently saving a flat multi-key (key and group) map of resources. This would require a rework for archive-session-specific persistent information
- Proper handling for cookies, headers that set cookies, and other associated persisting issues
  - Save a snapshot of the cookies during the archive?
- Exporting or importing an archive
- Better error handling for debugger api errors
- Better Saved Resources styling for long url's
- Better popup menu styling, in general