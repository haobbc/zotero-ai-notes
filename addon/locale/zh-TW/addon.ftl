startup-begin = 插件載入中
startup-finish = 插件已就緒
prefs-title = Zotero AI Notes
menuitem-label-pdf = 產生 AI 摘要（直接讀 PDF）
menuitem-label-text = 產生 AI 摘要（純文字）
pdf-mode-unsupported = { $provider } 目前無法直接讀 PDF 檔。請改用「產生 AI 摘要（純文字）」，或切換到 ChatGPT 或 Grok。
xai-login-required = 請先在 Zotero AI Notes 設定中以 SuperGrok 登入
xai-status-logged-out = 尚未登入
xai-status-logged-in = 已登入{ $email ->
    [none] {""}
   *[other] {"："}{ $email }
}
xai-status-waiting = 請在瀏覽器中授權，驗證碼：{ $code }
xai-status-error = 登入失敗：{ $error }
chatgpt-login-required = 請先在 Zotero AI Notes 設定中以 ChatGPT 登入
chatgpt-status-logged-out = 尚未登入
chatgpt-status-logged-in = 已登入{ $email ->
    [none] {""}
   *[other] {"："}{ $email }
}
chatgpt-status-waiting = 請在瀏覽器中完成登入…
chatgpt-status-error = 登入失敗：{ $error }
