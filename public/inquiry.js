/* global crypto, document, fetch, window */

      // One id per submission: a retry after an error names the same submission,
      // so it can never create a second lead.
      var submissionId = crypto.randomUUID();
      var form = document.getElementById("inquiry");
      var error = document.getElementById("error");
      var send = document.getElementById("send");
      var show = function (message) {
        error.textContent = message;
        error.hidden = !message;
      };
      var turnstileRequired = false;
      var turnstileToken = "";
      var widgetId;
      // Fetch deployment configuration at runtime; no rebuild when keys change.
      var configuration = fetch("/api/ingest/website/config")
        .then(function (response) { if (!response.ok) throw new Error(); return response.json(); })
        .then(function (config) {
          turnstileRequired = config.enabled;
          if (!config.enabled) return;
          document.getElementById("turnstile").hidden = false;
          if (!config.siteKey) { show("Please complete the check above."); return; }
          var script = document.createElement("script");
          script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
          script.onload = function () {
            widgetId = window.turnstile.render("#turnstile", {
              sitekey: config.siteKey,
              callback: function (token) { turnstileToken = token; },
              "expired-callback": function () { turnstileToken = ""; },
              "error-callback": function () { turnstileToken = ""; show("Please complete the check above."); },
            });
          };
          script.onerror = function () { show("Please complete the check above."); };
          document.head.appendChild(script);
        }).catch(function () { turnstileRequired = true; show("Please complete the check above."); });
      form.addEventListener("submit", async function (event) {
        event.preventDefault();
        var field = function (name) {
          return form.elements[name].value.trim();
        };
        var guests = field("guestCount");
        if (!field("name")) return show("Enter your name.");
        if (!field("email") && !field("phone"))
          return show("Enter an email address or phone number.");
        if (guests && !/^\d+$/.test(guests)) return show("Guests must be a whole number.");
        await configuration;
        if (turnstileRequired && !turnstileToken) return show("Please complete the check above.");
        show("");
        send.disabled = true;
        fetch("/api/ingest/website", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            submissionId: submissionId,
            turnstileToken: turnstileToken,
            name: field("name"),
            email: field("email"),
            phone: field("phone"),
            eventDate: field("eventDate"),
            guestCount: guests ? Number(guests) : null,
            location: field("location"),
            eventType: field("eventType"),
            message: field("message"),
            company: form.elements.company.value,
          }),
        })
          .then(function (response) {
            if (response.ok) {
              form.hidden = true;
              document.getElementById("thanks").hidden = false;
              return;
            }
            return response.json().then(
              function (body) {
                show(
                  response.status === 429
                    ? "We have received several inquiries from you already. Please try again later."
                    : (body.error && body.error.message) || "Something went wrong. Please try again.",
                );
              },
              function () {
                show("Something went wrong. Please try again.");
              },
            );
          })
          .catch(function () {
            show("We couldn't send your inquiry. Check your connection and try again.");
          })
          .then(function () {
            send.disabled = false;
            if (!form.hidden && widgetId !== undefined) {
              turnstileToken = "";
              window.turnstile.reset(widgetId);
            }
          });
      });
