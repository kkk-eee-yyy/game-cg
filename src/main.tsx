import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

// 不包 StrictMode：开发环境重复挂载 effect 会创建两套 WebGL 场景 / 音频上下文。
createRoot(document.getElementById("root")!).render(<App />);
