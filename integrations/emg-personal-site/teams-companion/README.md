# Teams Free desktop companion — owner-local pilot

Chrome/Edge on Windows and macOS. It opens the public Teams Free web client in the owner's normal browser session, and can reopen it automatically when that browser starts. The account remains signed in only for as long as Microsoft allows. It does not collect cookies, passwords, tokens, messages, page content, or control a different account. No private Microsoft endpoints or background scraping. This is not a Teams data integration, and the Loop plugin must not claim to see Teams messages.

## Installation (private testing only)
1. Each owner uses their own separate browser profile; no profile exports or shared credentials. Load this directory as an unpacked extension in Chrome or Edge's extension management screen. Use a pinned icon.
2. Click Open Microsoft Teams once and complete the ordinary Microsoft sign-in, including MFA if requested. Enable Reopen Teams when this browser starts. Use the operating system's normal Login Items (macOS) or Startup Apps (Windows) for the browser if desired.
3. Quit and reopen the browser and verify Teams opens and the existing session is still valid. If Microsoft requests authentication, complete it normally. Disable the checkbox or remove the extension to stop it.
4. Validate on both OSes; browser suspension, sleep, MFA and session expiry affect availability. The companion does not run when the browser is closed.

## Remaining Teams data path
Use Microsoft's supported export of your own chat history for a user-reviewed business-only proof of concept; do not upload full personal exports to shared storage. Review the service's terms and confirm a provider-permitted automated collection path before developing unattended synchronization. No browser data capture or export upload implemented in this release. Treat Teams as COMPANION_REQUIRED / sync unverified in Loop. An open Teams browser by itself does not give ChatGPT access to its messages.
