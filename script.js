const SUPABASE_URL = "https://wjqftennwuikjaubmnkq.supabase.co";
const SUPABASE_KEY = "sb_publishable_WJoWZqpkySBjVlbBiSWIdQ_I6ZtAxdl";
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const todayStr = new Date().toLocaleDateString("en-CA");
if (document.getElementById("memberJoinDate")) document.getElementById("memberJoinDate").value = todayStr;
if (document.getElementById("splitDate")) document.getElementById("splitDate").value = todayStr;

function syncTripCode(code) {
    const clean = code.trim().toUpperCase();
    ["joinCode", "memberTripCode", "routeTripCode", "splitTripCode", "historyTripCode", "balanceTripCode", "settlementTripCode"]
        .forEach(id => {
            const el = document.getElementById(id);
            if (el && !el.value) el.value = clean;
        });
}

window.copyJoinCode = function(code, btn) {
    navigator.clipboard.writeText(code).then(() => {
        const originalText = btn.textContent;
        btn.textContent = "Copied! ✅";
        setTimeout(() => {
            btn.textContent = originalText;
        }, 2000);
    }).catch(() => {
        alert("Could not copy automatically. Code: " + code);
    });
};

// 1. CREATE TRIP (with Auto-Admin, Date Validation, Initial Route & Copy Code)
document.getElementById("tripForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const submitBtn = this.querySelector('button[type="submit"]');
    const message = document.getElementById("message");

    const joinCode = Math.random().toString(36).substring(2, 8).toUpperCase();
    const creatorName = document.getElementById("creatorName").value.trim();
    const origin = document.getElementById("origin").value.trim();
    const destination = document.getElementById("destination").value.trim();
    const startDate = document.getElementById("startDate").value;
    const endDate = document.getElementById("endDate").value;

    if (endDate < startDate) {
        message.textContent = "End date cannot be earlier than start date.";
        return;
    }

    const trip = {
        name: document.getElementById("tripName").value.trim(),
        origin: origin,
        destination: destination,
        start_date: startDate,
        end_date: endDate,
        currency: document.getElementById("currency").value.trim() || "INR",
        join_code: joinCode
    };

    submitBtn.disabled = true;
    message.textContent = "Creating trip...";

    try {
        const { data, error } = await db.from("trips").insert([trip]).select();

        if (error) {
            message.textContent = "Error: " + error.message;
            return;
        }

        const createdTrip = data[0];

        const { error: memberError } = await db.from("members").insert([{
            trip_id: createdTrip.id,
            name: creatorName,
            role: "admin",
            joined_at: startDate
        }]);

        if (memberError) {
            message.textContent = "Trip created, but error adding admin: " + memberError.message;
            return;
        }

        await db.from("route_stops").insert([
            { trip_id: createdTrip.id, stop_order: 1, location_name: origin, travel_mode: "origin", notes: "Starting point" },
            { trip_id: createdTrip.id, stop_order: 2, location_name: destination, travel_mode: "train", notes: "Final destination" }
        ]);

        syncTripCode(createdTrip.join_code);

        message.innerHTML = `
            <h3>Trip created successfully! 🎉</h3>
            <p>Trip: <strong>${createdTrip.name}</strong> (${origin} → ${destination})</p>
            <p>Admin: <strong>${creatorName}</strong></p>
            <p>
                Join Code: <strong>${createdTrip.join_code}</strong>
                <button type="button" onclick="copyJoinCode('${createdTrip.join_code}', this)" style="margin-left:8px; padding:4px 10px; font-size:12px; background:#16a34a; color:#fff; border:none; border-radius:4px; cursor:pointer;">📋 Copy Code</button>
            </p>
        `;
        this.reset();
    } finally {
        submitBtn.disabled = false;
    }
});

// 2. JOIN TRIP (Duplicate-Name Guard, Trip Window Date Clamp & Double-Submit Lock)
document.getElementById("joinForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const submitBtn = this.querySelector('button[type="submit"]');
    const code = document.getElementById("joinCode").value.trim().toUpperCase();
    const memberName = document.getElementById("memberName").value.trim();
    const joinDate = document.getElementById("memberJoinDate").value || todayStr;
    const joinMessage = document.getElementById("joinMessage");

    submitBtn.disabled = true;
    joinMessage.textContent = "Searching for trip...";

    try {
        const { data: trip, error: tripError } = await db
            .from("trips")
            .select("id, name, start_date, end_date, is_closed")
            .eq("join_code", code)
            .maybeSingle();

        if (tripError || !trip) {
            joinMessage.textContent = "Trip not found. Check your join code.";
            return;
        }

        if (trip.is_closed) {
            joinMessage.textContent = "This trip is already closed.";
            return;
        }

        const tripStart = trip.start_date ? trip.start_date.split("T")[0] : null;
        const tripEnd = trip.end_date ? trip.end_date.split("T")[0] : null;

        if ((tripStart && joinDate < tripStart) || (tripEnd && joinDate > tripEnd)) {
            joinMessage.textContent = `Join date must be between ${tripStart} and ${tripEnd}.`;
            return;
        }

        const { data: existingMember } = await db
            .from("members")
            .select("id")
            .eq("trip_id", trip.id)
            .ilike("name", memberName)
            .maybeSingle();

        if (existingMember) {
            joinMessage.textContent = `"${memberName}" is already a member of this trip!`;
            return;
        }

        const { error: memberError } = await db.from("members").insert([{
            trip_id: trip.id,
            name: memberName,
            role: "member",
            joined_at: joinDate
        }]);

        if (memberError) {
            joinMessage.textContent = "Error joining: " + memberError.message;
        } else {
            syncTripCode(code);
            joinMessage.textContent = `${memberName} joined "${trip.name}" (Active from ${joinDate})!`;
            this.reset();
            document.getElementById("memberJoinDate").value = todayStr;
        }
    } finally {
        submitBtn.disabled = false;
    }
});

// 3. VIEW MEMBERS, EDIT TRIP DATES, COPY CODE & MARK AS LEFT EARLY
async function loadMembers() {
    const code = document.getElementById("memberTripCode").value.trim().toUpperCase();
    const membersList = document.getElementById("membersList");
    if (!code) return;

    membersList.innerHTML = "<li>Loading members...</li>";

    const { data: trip, error: tripError } = await db
        .from("trips")
        .select("id, name, start_date, end_date")
        .eq("join_code", code)
        .maybeSingle();

    if (tripError || !trip) {
        membersList.innerHTML = "<li>Trip not found.</li>";
        return;
    }

    const { data: members, error } = await db
        .from("members")
        .select("id, name, role, joined_at, left_at")
        .eq("trip_id", trip.id);

    if (error) {
        membersList.innerHTML = `<li>Error: ${error.message}</li>`;
        return;
    }

    const startStr = trip.start_date ? trip.start_date.split("T")[0] : "";
    const endStr = trip.end_date ? trip.end_date.split("T")[0] : "";

    membersList.innerHTML = `
        <li style="list-style:none; background:#eff6ff; border:1px solid #bfdbfe; padding:10px; border-radius:8px; margin-bottom:10px;">
            <strong>${trip.name}</strong> (${code}) — Dates: <strong>${startStr}</strong> to <strong>${endStr}</strong>
            <button type="button" onclick="copyJoinCode('${code}', this)" style="margin-left:10px; padding:4px 10px; font-size:12px; background:#16a34a; color:#fff; border:none; border-radius:4px; cursor:pointer;">📋 Copy Code</button>
            <button type="button" onclick="editTripDates('${trip.id}', '${startStr}', '${endStr}')" style="margin-left:6px; padding:4px 10px; font-size:12px; background:#2563eb; color:#fff; border:none; border-radius:4px; cursor:pointer;">Edit Trip Dates</button>
        </li>
    `;

    if (!members || members.length === 0) {
        membersList.innerHTML += "<li>No members found.</li>";
        return;
    }

    members.forEach(member => {
        const li = document.createElement("li");
        const joinedDateStr = member.joined_at ? member.joined_at.split("T")[0] : "Start";
        const statusText = member.left_at
            ? `❌ Left on ${member.left_at.split("T")[0]}`
            : `✅ Active (Joined: ${joinedDateStr})`;

        li.innerHTML = `
            <strong>${member.name}</strong> [${member.role.toUpperCase()}] — ${statusText}
            ${!member.left_at ? `<button type="button" onclick="markMemberLeft('${member.id}', '${joinedDateStr}')" style="margin-left:8px; padding:4px 8px; font-size:12px; background:#f59e0b;">Mark as Left</button>` : ""}
        `;
        membersList.appendChild(li);
    });
}

document.getElementById("loadMembersBtn").addEventListener("click", loadMembers);

window.editTripDates = async function(tripId, currentStart, currentEnd) {
    const newStart = prompt("Enter new trip START date (YYYY-MM-DD):", currentStart || todayStr);
    if (newStart === null) return;

    const newEnd = prompt("Enter new trip END date (YYYY-MM-DD):", currentEnd || todayStr);
    if (newEnd === null) return;

    const cleanStart = newStart.trim();
    const cleanEnd = newEnd.trim();

    if (!cleanStart || !cleanEnd) {
        alert("Both start date and end date are required.");
        return;
    }

    if (cleanEnd < cleanStart) {
        alert(`End date (${cleanEnd}) cannot be earlier than start date (${cleanStart}).`);
        return;
    }

    const { error } = await db
        .from("trips")
        .update({ start_date: cleanStart, end_date: cleanEnd })
        .eq("id", tripId);

    if (error) {
        alert("Error updating trip dates: " + error.message);
    } else {
        loadMembers();
    }
};

window.markMemberLeft = async function(memberId, joinedDateStr) {
    const leaveDate = prompt("Enter leave date (YYYY-MM-DD):", todayStr);
    if (!leaveDate) return;

    if (joinedDateStr && joinedDateStr !== "Start" && leaveDate < joinedDateStr) {
        alert(`Leave date cannot be earlier than join date (${joinedDateStr}).`);
        return;
    }

    const { error } = await db
        .from("members")
        .update({ left_at: leaveDate })
        .eq("id", memberId);

    if (error) {
        alert("Error updating member: " + error.message);
    } else {
        loadMembers();
    }
};

// 4. MULTI-STOP ROUTE PLANNER
async function loadRoute() {
    const code = document.getElementById("routeTripCode").value.trim().toUpperCase();
    const routeList = document.getElementById("routeList");
    if (!code) return;

    routeList.innerHTML = "<p>Loading route...</p>";

    const { data: trip } = await db.from("trips").select("id").eq("join_code", code).maybeSingle();
    if (!trip) {
        routeList.innerHTML = "<p>Trip not found.</p>";
        return;
    }

    const { data: stops, error } = await db
        .from("route_stops")
        .select("*")
        .eq("trip_id", trip.id)
        .order("stop_order", { ascending: true });

    if (error) {
        routeList.innerHTML = `<p>Error loading route: ${error.message}</p>`;
        return;
    }

    if (!stops || stops.length === 0) {
        routeList.innerHTML = "<p>No stops added yet.</p>";
        return;
    }

    routeList.innerHTML = "";
    stops.forEach((stop, idx) => {
        const card = document.createElement("div");
        card.style.cssText = "border:1px solid #cbd5e1; padding:12px; margin-bottom:10px; border-radius:8px; background:#fff;";
        card.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <div>
                    <strong>Stop #${idx + 1}: ${stop.location_name}</strong>
                    ${idx > 0 ? `<span style="background:#e0f2fe; color:#0369a1; padding:2px 8px; border-radius:12px; font-size:12px; margin-left:6px;">via ${stop.travel_mode}</span>` : `<span style="background:#dcfce7; color:#15803d; padding:2px 8px; border-radius:12px; font-size:12px; margin-left:6px;">Origin</span>`}
                </div>
                <div>
                    ${idx > 0 ? `<button type="button" onclick="moveStop('${trip.id}', '${stop.id}', -1)" style="padding:4px 8px; font-size:12px;">↑</button>` : ""}
                    ${idx < stops.length - 1 ? `<button type="button" onclick="moveStop('${trip.id}', '${stop.id}', 1)" style="padding:4px 8px; font-size:12px;">↓</button>` : ""}
                    <button type="button" onclick="changeStopMode('${stop.id}', '${stop.travel_mode}')" style="padding:4px 8px; font-size:12px; background:#0284c7;">Mode</button>
                    <button type="button" onclick="deleteStop('${trip.id}', '${stop.id}')" style="padding:4px 8px; font-size:12px; background:#dc2626;">Delete</button>
                </div>
            </div>
            <p style="margin:6px 0 0; font-size:13px; color:#475569;">
                ${stop.arrival_time ? `Arr: ${stop.arrival_time.replace("T", " ").slice(0, 16)} | ` : ""}
                ${stop.departure_time ? `Dep: ${stop.departure_time.replace("T", " ").slice(0, 16)} | ` : ""}
                ${stop.duration_notes ? `Stay: ${stop.duration_notes} | ` : ""}
                ${stop.notes ? `Notes: ${stop.notes}` : ""}
            </p>
        `;
        routeList.appendChild(card);
    });
}

document.getElementById("loadRouteBtn").addEventListener("click", loadRoute);

document.getElementById("stopForm").addEventListener("submit", async function(event) {
    event.preventDefault();
    const submitBtn = this.querySelector('button[type="submit"]');
    const code = document.getElementById("routeTripCode").value.trim().toUpperCase();
    const routeMessage = document.getElementById("routeMessage");

    if (!code) {
        routeMessage.textContent = "Enter the trip join code above first.";
        return;
    }

    submitBtn.disabled = true;

    try {
        const { data: trip } = await db.from("trips").select("id").eq("join_code", code).maybeSingle();
        if (!trip) {
            routeMessage.textContent = "Trip not found.";
            return;
        }

        const { data: existingStops } = await db
            .from("route_stops")
            .select("id, stop_order")
            .eq("trip_id", trip.id)
            .order("stop_order", { ascending: true });

        const stops = existingStops || [];
        const posInput = parseInt(document.getElementById("stopPosition").value, 10);
        const targetOrder = (!isNaN(posInput) && posInput >= 1 && posInput <= stops.length + 1)
            ? posInput
            : stops.length + 1;

        for (const s of stops) {
            if (s.stop_order >= targetOrder) {
                await db.from("route_stops").update({ stop_order: s.stop_order + 1 }).eq("id", s.id);
            }
        }

        const newStop = {
            trip_id: trip.id,
            stop_order: targetOrder,
            location_name: document.getElementById("stopLocation").value.trim(),
            travel_mode: document.getElementById("stopMode").value,
            arrival_time: document.getElementById("stopArrival").value || null,
            departure_time: document.getElementById("stopDeparture").value || null,
            duration_notes: document.getElementById("stopDuration").value.trim(),
            notes: document.getElementById("stopNotes").value.trim()
        };

        const { error } = await db.from("route_stops").insert([newStop]);
        if (error) {
            routeMessage.textContent = "Error adding stop: " + error.message;
        } else {
            routeMessage.textContent = "Stop added!";
            this.reset();
            loadRoute();
        }
    } finally {
        submitBtn.disabled = false;
    }
});

window.moveStop = async function(tripId, stopId, direction) {
    const { data: stops } = await db
        .from("route_stops")
        .select("id, stop_order")
        .eq("trip_id", tripId)
        .order("stop_order", { ascending: true });

    const idx = stops.findIndex(s => s.id === stopId);
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= stops.length) return;

    const current = stops[idx];
    const target = stops[swapIdx];

    await db.from("route_stops").update({ stop_order: target.stop_order }).eq("id", current.id);
    await db.from("route_stops").update({ stop_order: current.stop_order }).eq("id", target.id);
    loadRoute();
};

window.changeStopMode = async function(stopId, currentMode) {
    const newMode = prompt("Enter travel mode (car/cab, bus, train, flight, bike/two-wheeler, walking):", currentMode);
    if (!newMode) return;
    await db.from("route_stops").update({ travel_mode: newMode.trim().toLowerCase() }).eq("id", stopId);
    loadRoute();
};

window.deleteStop = async function(tripId, stopId) {
    await db.from("route_stops").delete().eq("id", stopId);
    const { data: stops } = await db
        .from("route_stops")
        .select("id")
        .eq("trip_id", tripId)
        .order("stop_order", { ascending: true });

    for (let i = 0; i < stops.length; i++) {
        await db.from("route_stops").update({ stop_order: i + 1 }).eq("id", stops[i].id);
    }
    loadRoute();
};

// 5. ADD & SPLIT EXPENSE (Equal, Exact, Late-Joiner Filter & Double-Submit Lock)
let loadedTripMembers = [];
let loadedSplitTripCode = "";

async function renderSplitParticipants() {
    const splitMembers = document.getElementById("splitMembers");
    const expenseDate = document.getElementById("splitDate").value || todayStr;
    const splitType = document.getElementById("splitType").value;

    if (loadedTripMembers.length === 0) return;

    splitMembers.innerHTML = "<h4>Select participants (auto-checked if active on expense date):</h4>";

    loadedTripMembers.forEach(member => {
        const joinDateClean = member.joined_at ? member.joined_at.split("T")[0] : null;
        const leaveDateClean = member.left_at ? member.left_at.split("T")[0] : null;

        const joinedOk = !joinDateClean || expenseDate >= joinDateClean;
        const leftOk = !leaveDateClean || expenseDate <= leaveDateClean;
        const isEligible = joinedOk && leftOk;

        const row = document.createElement("div");
        row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:8px; padding:6px 8px; background:#f8fafc; border-radius:6px;";

        const badge = !joinedOk
            ? `<small style="color:#d97706;">(Joined later: ${joinDateClean})</small>`
            : (!leftOk ? `<small style="color:#dc2626;">(Left early: ${leaveDateClean})</small>` : "");

        row.innerHTML = `
            <label style="display:flex; align-items:center; gap:8px; margin:0; cursor:pointer; flex:1;">
                <input type="checkbox" class="splitParticipant" value="${member.id}" ${isEligible ? "checked" : ""} style="width:auto; margin:0;">
                <span>${member.name} ${badge}</span>
            </label>
            ${splitType === "exact" ? `<input type="number" step="0.01" min="0" placeholder="₹ exact" class="exactAmountInput" data-member-id="${member.id}" style="width:110px; margin:0;">` : ""}
        `;
        splitMembers.appendChild(row);
    });
}

document.getElementById("loadSplitMembersBtn").addEventListener("click", async function() {
    const code = document.getElementById("splitTripCode").value.trim().toUpperCase();
    const splitMembers = document.getElementById("splitMembers");
    splitMembers.textContent = "Loading members...";

    const { data: trip } = await db.from("trips").select("id").eq("join_code", code).maybeSingle();
    if (!trip) {
        splitMembers.textContent = "Trip not found.";
        return;
    }

    const { data: members, error } = await db
        .from("members")
        .select("id, name, joined_at, left_at")
        .eq("trip_id", trip.id);

    if (error || !members) {
        splitMembers.textContent = "Error loading members.";
        return;
    }

    loadedTripMembers = members;
    loadedSplitTripCode = code;

    const payerSelect = document.getElementById("splitPayer");
    payerSelect.innerHTML = '<option value="">Select payer</option>';
    members.forEach(member => {
        const option = document.createElement("option");
        option.value = member.id;
        option.textContent = member.name;
        payerSelect.appendChild(option);
    });

    renderSplitParticipants();
});

document.getElementById("splitDate").addEventListener("change", renderSplitParticipants);
document.getElementById("splitType").addEventListener("change", renderSplitParticipants);

document.getElementById("splitForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const submitBtn = this.querySelector('button[type="submit"]');
    const code = document.getElementById("splitTripCode").value.trim().toUpperCase();
    const title = document.getElementById("splitExpenseTitle").value.trim();
    const amount = Number(document.getElementById("splitAmount").value);
    const category = document.getElementById("splitCategory").value;
    const expenseDate = document.getElementById("splitDate").value;
    const payerId = document.getElementById("splitPayer").value;
    const splitType = document.getElementById("splitType").value;
    const message = document.getElementById("splitMessage");

    if (loadedSplitTripCode && code !== loadedSplitTripCode) {
        message.textContent = "Trip code changed — click 'Load Members' first.";
        return;
    }

    const selectedMembers = Array.from(document.querySelectorAll(".splitParticipant:checked"))
        .map(cb => cb.value);

    if (!Number.isFinite(amount) || amount <= 0) {
        message.textContent = "Enter a valid amount.";
        return;
    }
    if (!payerId || selectedMembers.length === 0) {
        message.textContent = "Select a payer and at least one participant.";
        return;
    }

    const totalPaise = Math.round(amount * 100);
    let splitRows = [];

    if (splitType === "equal") {
        const baseShare = Math.floor(totalPaise / selectedMembers.length);
        const remainder = totalPaise % selectedMembers.length;

        splitRows = selectedMembers.map((memberId, index) => ({
            member_id: memberId,
            amount_paise: baseShare + (index < remainder ? 1 : 0)
        }));
    } else {
        let sumExactPaise = 0;
        selectedMembers.forEach(memberId => {
            const input = document.querySelector(`.exactAmountInput[data-member-id="${memberId}"]`);
            const valPaise = Math.round((Number(input ? input.value : 0)) * 100);
            sumExactPaise += valPaise;
            splitRows.push({ member_id: memberId, amount_paise: valPaise });
        });

        if (sumExactPaise !== totalPaise) {
            message.textContent = `Exact amounts (₹${(sumExactPaise / 100).toFixed(2)}) must equal total (₹${amount.toFixed(2)}).`;
            return;
        }
    }

    submitBtn.disabled = true;
    message.textContent = "Saving expense...";

    try {
        const { data: trip } = await db.from("trips").select("id, is_closed").eq("join_code", code).maybeSingle();
        if (!trip) {
            message.textContent = "Trip not found.";
            return;
        }
        if (trip.is_closed) {
            message.textContent = "This trip is already closed.";
            return;
        }

        const { data: expense, error: expenseError } = await db
            .from("expenses")
            .insert([{
                trip_id: trip.id,
                title: title,
                amount_paise: totalPaise,
                category: category,
                expense_date: expenseDate,
                paid_by_member_id: payerId,
                split_type: splitType
            }])
            .select()
            .single();

        if (expenseError || !expense) {
            message.textContent = "Error saving expense: " + (expenseError ? expenseError.message : "Unknown");
            return;
        }

        const rowsWithExpenseId = splitRows.map(r => ({ ...r, expense_id: expense.id }));
        const { error: splitError } = await db.from("expense_splits").insert(rowsWithExpenseId);

        if (splitError) {
            message.textContent = "Error saving splits: " + splitError.message;
            return;
        }

        message.textContent = `Saved "${title}" (₹${amount.toFixed(2)}) split among ${selectedMembers.length} member(s)!`;
        document.getElementById("splitExpenseTitle").value = "";
        document.getElementById("splitAmount").value = "";
    } finally {
        submitBtn.disabled = false;
    }
});

// 6. EXPENSE HISTORY
document.getElementById("loadExpensesBtn").addEventListener("click", async function() {
    const code = document.getElementById("historyTripCode").value.trim().toUpperCase();
    const expensesList = document.getElementById("expensesList");
    expensesList.textContent = "Loading expenses...";

    const { data: trip } = await db.from("trips").select("id").eq("join_code", code).maybeSingle();
    if (!trip) {
        expensesList.textContent = "Trip not found.";
        return;
    }

    const { data: expenses } = await db
        .from("expenses")
        .select("id, title, amount_paise, category, expense_date, paid_by_member_id, split_type")
        .eq("trip_id", trip.id)
        .order("expense_date", { ascending: false });

    const { data: members } = await db.from("members").select("id, name").eq("trip_id", trip.id);

    expensesList.innerHTML = "";
    if (!expenses || expenses.length === 0) {
        expensesList.textContent = "No expenses added yet.";
        return;
    }

    expenses.forEach(expense => {
        const payer = members.find(m => m.id === expense.paid_by_member_id);
        const li = document.createElement("li");
        li.textContent = `${(expense.expense_date || "").split("T")[0]} | ${expense.title} — ₹${(expense.amount_paise / 100).toFixed(2)} [${expense.category}] • Paid by ${payer ? payer.name : "Unknown"} (${expense.split_type})`;
        expensesList.appendChild(li);
    });
});

// 7. LIVE RUNNING BALANCES
document.getElementById("loadBalancesBtn").addEventListener("click", async function() {
    const code = document.getElementById("balanceTripCode").value.trim().toUpperCase();
    const output = document.getElementById("balancesList");
    if (!code) return;

    output.innerHTML = "Calculating balances...";

    const { data: trip } = await db.from("trips").select("id").eq("join_code", code).maybeSingle();
    if (!trip) {
        output.innerHTML = "Trip not found.";
        return;
    }

    const { data: members } = await db.from("members").select("id, name").eq("trip_id", trip.id);
    const { data: expenses } = await db.from("expenses").select("id, amount_paise, paid_by_member_id").eq("trip_id", trip.id);

    if (!expenses || expenses.length === 0) {
        output.innerHTML = "No expenses recorded yet.";
        return;
    }

    const { data: splits } = await db
        .from("expense_splits")
        .select("expense_id, member_id, amount_paise")
        .in("expense_id", expenses.map(e => e.id));

    const balances = {};
    members.forEach(m => balances[m.id] = { name: m.name, paid: 0, consumed: 0 });

    expenses.forEach(e => {
        if (balances[e.paid_by_member_id]) {
            balances[e.paid_by_member_id].paid += Number(e.amount_paise);
        }
    });

    (splits || []).forEach(s => {
        if (balances[s.member_id]) {
            balances[s.member_id].consumed += Number(s.amount_paise);
        }
    });

    let html = "";
    Object.values(balances).forEach(m => {
        const net = m.paid - m.consumed;
        const color = net >= 0 ? "#15803d" : "#dc2626";
        html += `
            <div style="border-bottom:1px solid #e2e8f0; padding:8px 0;">
                <strong>${m.name}</strong> — Paid: ₹${(m.paid / 100).toFixed(2)} | Consumed: ₹${(m.consumed / 100).toFixed(2)} |
                <span style="color:${color}; font-weight:bold;">
                    ${net >= 0 ? `Gets back ₹${(net / 100).toFixed(2)}` : `Owes ₹${(Math.abs(net) / 100).toFixed(2)}`}
                </span>
            </div>
        `;
    });

    output.innerHTML = html;
});

// 8. END-OF-TRIP ANALYTICS, CHARTS & MINIMAL SETTLEMENT
let categoryChartInstance = null;
let dayChartInstance = null;

document.getElementById("closeTripBtn").addEventListener("click", async function() {
    const code = document.getElementById("settlementTripCode").value.trim().toUpperCase();
    if (!code) return;
    await db.from("trips").update({ is_closed: true }).eq("join_code", code);
    alert("Trip marked as closed!");
    document.getElementById("loadSettlementBtn").click();
});

document.getElementById("loadSettlementBtn").addEventListener("click", async function() {
    const code = document.getElementById("settlementTripCode").value.trim().toUpperCase();
    const summaryDiv = document.getElementById("analyticsSummary");
    const output = document.getElementById("settlementList");
    if (!code) return;

    output.innerHTML = "Generating report...";

    const { data: trip } = await db.from("trips").select("*").eq("join_code", code).maybeSingle();
    if (!trip) {
        output.innerHTML = "Trip not found.";
        return;
    }

    const { data: members } = await db.from("members").select("id, name").eq("trip_id", trip.id);
    const { data: expenses } = await db.from("expenses").select("*").eq("trip_id", trip.id).order("expense_date", { ascending: true });

    if (!expenses || expenses.length === 0) {
        output.innerHTML = "No expenses found.";
        return;
    }

    const { data: splits } = await db
        .from("expense_splits")
        .select("expense_id, member_id, amount_paise")
        .in("expense_id", expenses.map(e => e.id));

    let totalTripPaise = 0;
    const categoryTotals = {};
    const dayTotals = {};
    const balances = {};

    members.forEach(m => balances[m.id] = { name: m.name, paid: 0, consumed: 0 });

    expenses.forEach(e => {
        const amt = Number(e.amount_paise);
        totalTripPaise += amt;
        categoryTotals[e.category] = (categoryTotals[e.category] || 0) + amt;
        dayTotals[e.expense_date] = (dayTotals[e.expense_date] || 0) + amt;

        if (balances[e.paid_by_member_id]) {
            balances[e.paid_by_member_id].paid += amt;
        }
    });

    (splits || []).forEach(s => {
        if (balances[s.member_id]) {
            balances[s.member_id].consumed += Number(s.amount_paise);
        }
    });

    const avgPerPersonPaise = members.length > 0 ? Math.round(totalTripPaise / members.length) : 0;

    let tableRows = "";
    Object.values(balances).forEach(m => {
        const net = m.paid - m.consumed;
        tableRows += `
            <tr>
                <td style="padding:6px; border:1px solid #cbd5e1;">${m.name}</td>
                <td style="padding:6px; border:1px solid #cbd5e1;">₹${(m.paid / 100).toFixed(2)}</td>
                <td style="padding:6px; border:1px solid #cbd5e1;">₹${(m.consumed / 100).toFixed(2)}</td>
                <td style="padding:6px; border:1px solid #cbd5e1; color:${net >= 0 ? "#15803d" : "#dc2626"};">
                    ${net >= 0 ? `+₹${(net / 100).toFixed(2)}` : `-₹${(Math.abs(net) / 100).toFixed(2)}`}
                </td>
            </tr>
        `;
    });

    summaryDiv.innerHTML = `
        <div style="background:#f8fafc; padding:14px; border-radius:8px; margin-top:12px;">
            <h3>${trip.name} ${trip.is_closed ? "(CLOSED)" : "(ACTIVE)"}</h3>
            <p><strong>Total Trip Cost:</strong> ₹${(totalTripPaise / 100).toFixed(2)} | <strong>Avg per Person:</strong> ₹${(avgPerPersonPaise / 100).toFixed(2)}</p>
            <table style="width:100%; border-collapse:collapse; margin-top:10px; font-size:14px;">
                <thead>
                    <tr style="background:#e2e8f0;">
                        <th style="padding:6px; border:1px solid #cbd5e1;">Member</th>
                        <th style="padding:6px; border:1px solid #cbd5e1;">Paid</th>
                        <th style="padding:6px; border:1px solid #cbd5e1;">Consumed</th>
                        <th style="padding:6px; border:1px solid #cbd5e1;">Net</th>
                    </tr>
                </thead>
                <tbody>${tableRows}</tbody>
            </table>
        </div>
    `;

    if (typeof Chart !== "undefined") {
        if (categoryChartInstance) categoryChartInstance.destroy();
        if (dayChartInstance) dayChartInstance.destroy();

        categoryChartInstance = new Chart(document.getElementById("categoryChart"), {
            type: "doughnut",
            data: {
                labels: Object.keys(categoryTotals),
                datasets: [{
                    data: Object.values(categoryTotals).map(v => v / 100),
                    backgroundColor: ["#2563eb", "#16a34a", "#f59e0b", "#9333ea", "#ec4899", "#64748b"]
                }]
            },
            options: { plugins: { title: { display: true, text: "Category Breakdown (₹)" } } }
        });

        dayChartInstance = new Chart(document.getElementById("dayChart"), {
            type: "bar",
            data: {
                labels: Object.keys(dayTotals),
                datasets: [{
                    label: "Daily Spend (₹)",
                    data: Object.values(dayTotals).map(v => v / 100),
                    backgroundColor: "#2563eb"
                }]
            },
            options: { plugins: { title: { display: true, text: "Day-wise Spending Trend (₹)" } } }
        });
    }

    const creditors = [];
    const debtors = [];

    Object.values(balances).forEach(m => {
        const net = m.paid - m.consumed;
        if (net > 0) creditors.push({ name: m.name, amount: net });
        else if (net < 0) debtors.push({ name: m.name, amount: -net });
    });

    creditors.sort((a, b) => b.amount - a.amount);
    debtors.sort((a, b) => b.amount - a.amount);

    const settlements = [];
    let i = 0, j = 0;

    while (i < debtors.length && j < creditors.length) {
        const payment = Math.min(debtors[i].amount, creditors[j].amount);
        settlements.push({ from: debtors[i].name, to: creditors[j].name, amount: payment });

        debtors[i].amount -= payment;
        creditors[j].amount -= payment;

        if (debtors[i].amount === 0) i++;
        if (creditors[j].amount === 0) j++;
    }

    if (settlements.length === 0) {
        output.innerHTML = "<p><strong>Everyone is settled up!</strong></p>";
        return;
    }

    let html = `<h3>Minimal Settlement Plan (${settlements.length} transaction${settlements.length > 1 ? "s" : ""})</h3>`;
    settlements.forEach(s => {
        html += `
            <div style="border-left:4px solid #16a34a; background:#f0fdf4; padding:10px; margin-bottom:8px;">
                <strong>${s.from}</strong> pays <strong>${s.to}</strong>: <strong>₹${(s.amount / 100).toFixed(2)}</strong>
            </div>
        `;
    });
    output.innerHTML = html;
});
