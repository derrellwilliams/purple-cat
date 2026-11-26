import { render } from "preact";
import "./design/tokens.css";
import "./app.css";
import { App } from "./App";

// No long-press menus or text selection anywhere: small hands press and hold a lot.
document.addEventListener("contextmenu", (e) => e.preventDefault());

render(<App />, document.getElementById("app")!);
