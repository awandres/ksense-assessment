const API_KEY = "ak_22f61bf363305a097f7bcc964c1ed9c1df40d15c6467379a";
const BASE_URL = "https://assessment.ksensetech.com/api";

function sleep(ms) {
  return new Promise(function(resolve) {
    setTimeout(resolve, ms);
  });
}

async function fetchWithRetry(url, options) {
  for (var i = 0; i < 5; i++) {
    try {
      var response = await fetch(url, options);
      if (response.status === 500 || response.status === 503 || response.status === 429) {
        console.log("error fetching data, retrying");
        await sleep(500);
        continue;
      }
      return response;
    } catch (err) {
      console.log("FAIL:", err.message);
      await sleep(500);
    }
  }
  throw new Error("Max retries");
}

async function getAllPatients() {
  var patients = [];
  var page = 1;
  var hasMore = true;
  
  console.log("Fetching patients...");
  
  while (hasMore) {
    var response = await fetchWithRetry(BASE_URL + "/patients?page=" + page + "&limit=10", {
      headers: { "x-api-key": API_KEY }
    });
    var data = await response.json();
    
    if (!data.data) {
      console.log("Bad response, retrying page " + page);
      await sleep(500);
      continue;
    }
    patients.push(...data.data);

    if (data.pagination.hasNext) {
      page++;
    } else {
      hasMore = false;
    }
  }
  
  console.log("Total patients returned: " + patients.length);
  return patients;
}

// handle health calculations
function parseBloodPressure(bp) {
  if (!bp) return null;
  if (bp.indexOf('/') === -1) return null; // check for malformed bp (no slash)
  
  var systolic = parseInt(bp);
  var diastolic = parseInt(bp.slice(bp.indexOf('/') + 1));

  var result = {
    systolic: systolic,
    diastolic: diastolic
  };
  return result;
}

function calculateBPRisk(bp) {
  var parsedBp = parseBloodPressure(bp);
  if (!parsedBp || isNaN(parsedBp.systolic) || isNaN(parsedBp.diastolic)) return 0;
  
  if (parsedBp.systolic >= 140 || parsedBp.diastolic >= 90) {
    return 4;
  } else if (parsedBp.systolic >= 130 || parsedBp.diastolic >= 80) {
    return 3;
  } else if (parsedBp.systolic >= 120 && parsedBp.diastolic < 80) {
    return 2;
  } else {
    return 1;
  }
}

function calculateTempRisk(temp) {
  var score = 0;
  var hasFever = false;

  if (temp == null) {
    score = 0;
    hasFever = false;
  } else if (temp >= 101) {
    score = 2;
    hasFever = true;
  } else if (temp >= 99.6) {
    score = 1;
    hasFever = true;
  } else {
    score = 0;
    hasFever = false;
  }

  return { score: score, hasFever: hasFever };
}

function calculateAgeRisk(age) {
  if (!age) return 0;
  if (age > 65) {
    return 2;
  } else {
    return 1;
  }
}

function calculateDataQualityIssue(patient) {
  if (!patient.blood_pressure || patient.temperature == null || !patient.age) {
    return true;
  }
  var parsed = parseBloodPressure(patient.blood_pressure);
  if (!parsed || isNaN(parsed.systolic) || isNaN(parsed.diastolic)) {
    return true;
  }
  if (isNaN(parseFloat(patient.temperature))) {
    return true;
  }
  if (isNaN(parseInt(patient.age))) {
    return true;
  }
  return false;
}

// process patients to evaluate health risks
function processPatients(patients) {
  var highRiskPatients = [];
  var feverPatients = [];
  var dataQualityIssues = [];
  
  for (var i = 0; i < patients.length; i++) {
    var patient = patients[i];
    var patientId = patient.patient_id;
    
    // check bad data
    var hasBadData = calculateDataQualityIssue(patient);
    if (hasBadData) {
      dataQualityIssues.push(patientId);
    }
    
    // data is good, check for bp risk
    if (!hasBadData) {
      var totalRisk = calculateBPRisk(patient.blood_pressure) + calculateTempRisk(patient.temperature).score + calculateAgeRisk(patient.age);
      if (totalRisk >= 4) {
        highRiskPatients.push(patientId);
      }
    }
    
    // check fever
    if (calculateTempRisk(patient.temperature).hasFever) {
      feverPatients.push(patientId);
    }
  }
  
  return {
    high_risk_patients: highRiskPatients,
    fever_patients: feverPatients,
    data_quality_issues: dataQualityIssues
  };
}

async function submitResults(results) {
  
  var response = await fetchWithRetry(BASE_URL + "/submit-assessment", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY
    },
    body: JSON.stringify(results)
  });
  
  return response.json();
}

async function main() {  
  var patients = await getAllPatients(); 
  var results = processPatients(patients); 
  
  console.log("Results:");
  console.log("High risk:" + results.high_risk_patients);
  console.log("Fever:" + results.fever_patients);
  console.log("Bad data:" + results.data_quality_issues);

  
  var submission = await submitResults(results); 

  console.log("RESPONSE: ");
  console.log(JSON.stringify(submission, null, 2));
}

if (typeof window === 'undefined') {
  main();
}
