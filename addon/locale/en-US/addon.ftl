startup-begin = Plugin loading
startup-finish = Plugin ready
prefs-title = Zotero AI Notes
menuitem-label-pdf = Generate AI Summary (read PDF)
menuitem-label-text = Generate AI Summary (text only)
pdf-mode-unsupported = { $provider } cannot read a PDF file yet. Use “Generate AI Summary (text only)”, or switch to ChatGPT or Grok.
xai-login-required = Please log in with SuperGrok in Zotero AI Notes preferences
xai-status-logged-out = Not logged in
xai-status-logged-in = Logged in{ $email ->
    [none] {""}
   *[other] {" "}as { $email }
}
xai-status-waiting = Approve in your browser. Code: { $code }
xai-status-error = Login failed: { $error }
chatgpt-login-required = Please sign in with ChatGPT in Zotero AI Notes preferences
chatgpt-status-logged-out = Not signed in
chatgpt-status-logged-in = Signed in{ $email ->
    [none] {""}
   *[other] {" "}as { $email }
}
chatgpt-status-waiting = Finish signing in in your browser…
chatgpt-status-error = Sign-in failed: { $error }
