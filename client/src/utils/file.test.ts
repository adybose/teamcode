import { FileSystemItem } from "@/types/file"
import { describe, expect, it } from "vitest"
import {
    findParentDirectory,
    getFileById,
    initialFileStructure,
    isFileExist,
    sortFileSystemItem,
} from "./file"

const file = (id: string, name = id): FileSystemItem => ({
    id,
    name,
    type: "file",
    content: "",
})

const dir = (
    id: string,
    children: FileSystemItem[] = [],
    name = id,
): FileSystemItem => ({ id, name, type: "directory", children })

// root
// ├── src
// │   ├── utils
// │   │   └── helpers.js
// │   └── app.js
// └── README.md
const makeTree = () =>
    dir("root", [
        dir("src", [dir("utils", [file("helpers.js")]), file("app.js")]),
        file("README.md"),
    ])

const names = (item: FileSystemItem) =>
    (item.children ?? []).map((c) => c.name)

describe("initialFileStructure", () => {
    it("is a root directory containing index.js", () => {
        expect(initialFileStructure.type).toBe("directory")
        expect(initialFileStructure.name).toBe("root")
        expect(names(initialFileStructure)).toEqual(["index.js"])
        expect(initialFileStructure.children?.[0].content).toContain("sayHi")
    })
})

describe("findParentDirectory", () => {
    it("returns the root when its own id is given", () => {
        const tree = makeTree()
        expect(findParentDirectory(tree, "root")).toBe(tree)
    })

    it("finds a nested directory", () => {
        const found = findParentDirectory(makeTree(), "utils")
        expect(found?.id).toBe("utils")
        expect(names(found!)).toEqual(["helpers.js"])
    })

    it("returns null for a file id", () => {
        expect(findParentDirectory(makeTree(), "app.js")).toBeNull()
    })

    it("returns null for an unknown id", () => {
        expect(findParentDirectory(makeTree(), "missing")).toBeNull()
    })
})

describe("isFileExist", () => {
    it("is true when a child has the name", () => {
        expect(isFileExist(makeTree(), "README.md")).toBe(true)
        expect(isFileExist(makeTree(), "src")).toBe(true)
    })

    it("is false when no child has the name", () => {
        expect(isFileExist(makeTree(), "app.js")).toBe(false) // nested, not a direct child
    })

    it("is false when the directory has no children array", () => {
        expect(isFileExist(file("a.js"), "a.js")).toBe(false)
    })
})

describe("getFileById", () => {
    it("finds a deeply nested file", () => {
        expect(getFileById(makeTree(), "helpers.js")?.name).toBe("helpers.js")
    })

    it("finds directories too", () => {
        expect(getFileById(makeTree(), "src")?.type).toBe("directory")
    })

    it("returns null for an unknown id", () => {
        expect(getFileById(makeTree(), "missing")).toBeNull()
    })
})

describe("sortFileSystemItem", () => {
    it("puts directories before files and sorts each group A-Z", () => {
        const sorted = sortFileSystemItem(
            dir("root", [
                file("zeta.js"),
                dir("lib"),
                file("alpha.js"),
                dir("app"),
            ]),
        )
        expect(names(sorted)).toEqual(["app", "lib", "alpha.js", "zeta.js"])
    })

    it("puts dot-directories and dotfiles first within their group", () => {
        const sorted = sortFileSystemItem(
            dir("root", [
                file("index.js"),
                file(".gitignore"),
                dir("src"),
                dir(".github"),
                file(".env"),
            ]),
        )
        expect(names(sorted)).toEqual([
            ".github",
            "src",
            ".env",
            ".gitignore",
            "index.js",
        ])
    })

    it("sorts nested directories recursively", () => {
        const sorted = sortFileSystemItem(
            dir("root", [dir("src", [file("b.js"), dir("z"), file("a.js")])]),
        )
        expect(names(sorted.children![0])).toEqual(["z", "a.js", "b.js"])
    })

    it("leaves files untouched", () => {
        const f = file("a.js")
        expect(sortFileSystemItem(f)).toEqual(file("a.js"))
    })
})
