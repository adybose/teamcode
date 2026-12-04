import { describe, expect, it } from "vitest"
import { getIconClassName } from "./getIconClassName"

describe("getIconClassName", () => {
    it.each([
        ["index.ts", "vscode-icons:file-type-typescript"],
        ["main.py", "vscode-icons:file-type-python"],
        ["app.cpp", "vscode-icons:file-type-cpp"],
        ["package.json", "vscode-icons:file-type-npm"],
    ])("maps %s to %s", (name, expected) => {
        expect(getIconClassName(name)).toBe(expected)
    })

    it("replaces every underscore with a hyphen and drops the .svg extension", () => {
        // vscode-icons-js returns "file_type_light_js.svg" for .js
        expect(getIconClassName("app.js")).toBe("vscode-icons:file-type-light-js")
    })

    it("falls back to the default file icon for unknown types", () => {
        expect(getIconClassName("notes.unknownext")).toBe(
            "vscode-icons:default-file",
        )
    })
})
