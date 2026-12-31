import { mountSpec } from "./spec/ui";
import { mountCatalog } from "./catalog/ui";
import { sessionBridge } from "./main";
import { mountEditorLayout } from "./editor/layout";
import { mountEditorTools } from "./editor/tools";
import { mountUsageGuide } from "./editor/help";
import { mountSessionTools } from "./session/ui";
mountSpec();
mountCatalog();
mountEditorTools();
mountSessionTools(sessionBridge);
// Assemble the final guide once, after the tools have added their controls.
mountEditorLayout();
mountUsageGuide();
