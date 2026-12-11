(() => {
  const messagesBox = document.querySelector("[data-chat-messages]");
  if (messagesBox) {
    messagesBox.scrollTop = messagesBox.scrollHeight;
  }

  const form = document.querySelector("[data-chat-form]");
  if (!form) {
    const firstThread = document.querySelector(".chat-list-scroll a.chat-thread-item[href]");
    if (firstThread) {
      const target = new URL(firstThread.href, location.href);
      if (target.pathname !== location.pathname) location.assign(target.href);
    }
  }
  const input = document.querySelector("[data-chat-input]");
  const sendBtn = document.querySelector("[data-chat-send]");

  if (form && input) {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (input.value.trim()) {
          form.requestSubmit();
        }
      }
    });

    form.addEventListener("submit", async (event) => {
      const body = input.value.trim();
      if (!body) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      if (sendBtn) sendBtn.disabled = true;

      const csrfInput = form.querySelector('input[name="csrfmiddlewaretoken"]');
      const csrfToken = csrfInput ? csrfInput.value : "";

      try {
        const response = await fetch(form.action, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-Requested-With": "XMLHttpRequest",
            "X-CSRFToken": csrfToken,
          },
          body: JSON.stringify({ body }),
        });

        if (!response.ok) {
          form.submit();
          return;
        }

        const data = await response.json();
        if (data.ok && data.message && messagesBox) {
          const emptyNotice = messagesBox.querySelector("[data-chat-empty-thread]");
          if (emptyNotice) emptyNotice.remove();

          const row = document.createElement("div");
          row.className = "chat-bubble-row is-self";

          const meta = document.createElement("div");
          meta.className = "chat-bubble-meta";
          meta.textContent = `${data.message.sender_name} · ${data.message.created_at}`;

          const bubble = document.createElement("div");
          bubble.className = "chat-bubble";
          bubble.textContent = data.message.body;

          row.appendChild(meta);
          row.appendChild(bubble);
          messagesBox.appendChild(row);
          messagesBox.scrollTop = messagesBox.scrollHeight;
          input.value = "";
          input.focus();
        }
      } catch (_) {
        form.submit();
      } finally {
        if (sendBtn) sendBtn.disabled = false;
      }
    });
  }
})();
