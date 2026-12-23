import { start } from "./screen.js";

start(document, window.__TAURI__.core.invoke);
