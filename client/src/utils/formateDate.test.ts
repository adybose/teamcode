import { describe, expect, it } from "vitest"
import { formatDate } from "./formateDate"

// Build timestamps from local times so the tests pass in any timezone
const at = (hours: number, minutes: number) =>
    new Date(2024, 0, 15, hours, minutes).toISOString()

describe("formatDate", () => {
    it.each([
        [0, 5, "12:05 AM"], // midnight
        [9, 7, "9:07 AM"], // pads minutes, not hours
        [11, 59, "11:59 AM"],
        [12, 0, "12:00 PM"], // noon
        [13, 30, "1:30 PM"],
        [23, 59, "11:59 PM"],
    ])("formats %i:%i as %s", (hours, minutes, expected) => {
        expect(formatDate(at(hours, minutes))).toBe(expected)
    })
})
