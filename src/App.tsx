import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { MainWindow } from "./components/MainWindow";
import { CaptureWindow } from "./components/CaptureWindow";

function App() {
  const [windowLabel, setWindowLabel] = useState<string>("");

  useEffect(() => {
    const label = getCurrentWindow().label;
    setWindowLabel(label);
  }, []);

  if (windowLabel === "capture") {
    return <CaptureWindow />;
  }

  return <MainWindow />;
}

export default App;
