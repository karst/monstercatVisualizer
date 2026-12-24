// Admin login, shared by the visualizer menu, the upload page and the edit page.
// The login itself is a cookie that scripts cannot read; the server decides what is allowed.
(() => {
    "use strict";

    async function request(method, body) {
        const response = await fetch("./api/admin", {
            method,
            cache: "no-store",
            ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Something went wrong (${response.status}).`);
        set(data.admin === true);
    }

    function set(active) {
        admin.active = active;
        document.dispatchEvent(new Event("admin"));
    }

    const admin = {
        active: false,
        refresh: () => request("GET").catch(() => set(false)),
        login: (password) => request("POST", { password }),
        logout: () => request("DELETE")
    };
    window.admin = admin;

    /** On the upload and edit page: no password field needed while you are logged in. */
    admin.replacesPassword = (input) => {
        const show = () => {
            input.closest(".field").hidden = admin.active;
            input.closest(".field").style.display = admin.active ? "none" : "";
            input.required = !admin.active;
        };
        document.addEventListener("admin", show);
        admin.refresh();
    };
})();
